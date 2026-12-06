import type { Prisma, UserRole } from "@prisma/client"
import { prisma } from "@/lib/db"
import { sendSystemEmail, type SystemEmailParams } from "@/lib/emails/send-system-email"
import { memberEmailVerificationEmail } from "@/lib/emails/system-emails"
import { lockWorkshopTx } from "@/lib/member-mutations"
import { isUniqueConstraintError } from "@/lib/prisma-errors"
import { resendCooldownRemainingMs } from "@/lib/password-reset"
import {
  buildMemberEmailVerificationUrl,
  evaluateConfirmMemberEmail,
  evaluateRequesterAuthority,
  generateMemberEmailToken,
  hashMemberEmailToken,
  isMemberEmailVerificationExpired,
  memberEmailVerificationExpiry,
  type ConfirmMemberEmailFailure,
} from "@/lib/member-email-verification"

/**
 * Üye e-postası doğrulamasının veritabanı + posta çekirdeği (#1447).
 *
 * Kimlik doğrulama, rütbe kontrolü ve `revalidatePath` BURADA YOK — onlar
 * çağıranın işi (ekip ayarları action'ları; ileride #1448/#1449). Ham token
 * buradan dışarı çıkmaz: yalnız e-postanın gövdesine girer, çağıran bağlantıyı
 * göremez (`issuePasswordReset` ile aynı ilke).
 *
 * Veritabanı ve gönderici `deps` ile verilebilir (varsayılan: `prisma`,
 * `sendSystemEmail`). Testler `@/lib/db`'yi sahtelemeden en küçük yüzeyi taklit
 * eder (repo-guardrails §7; `writeAdminMemberEmail(db, …)` ile aynı desen).
 */

/** Her okumada aynı seçim: sahte veritabanı tek bir satır biçimi taklit eder. */
const ROW_SELECT = {
  id: true,
  userId: true,
  email: true,
  previousEmail: true,
  tokenHash: true,
  expiresAt: true,
  lastSentAt: true,
  selfInitiated: true,
  requestedById: true,
  requestedBy: {
    select: {
      workshopId: true,
      role: true,
      isActive: true,
      team: { select: { workshopId: true, permissions: true } },
      memberships: { select: { workshopId: true, role: true, isActive: true } },
    },
  },
  user: {
    select: {
      role: true,
      isActive: true,
      email: true,
      username: true,
      firstName: true,
      workshopId: true,
      workshop: { select: { name: true } },
    },
  },
} as const

export type StoredMemberEmailVerification = {
  id: string
  userId: string
  email: string
  previousEmail: string | null
  tokenHash: string
  expiresAt: Date
  lastSentAt: Date | null
  selfInitiated: boolean
  requestedById: string | null
  requestedBy: {
    workshopId: string
    role: UserRole
    isActive: boolean
    team: { workshopId: string; permissions: string[] } | null
    memberships: { workshopId: string; role: UserRole; isActive: boolean }[]
  } | null
  user: {
    role: UserRole
    isActive: boolean
    email: string | null
    username: string | null
    firstName: string | null
    workshopId: string
    workshop: { name: string }
  }
}

type VerificationDeleteWhere =
  | { id: string }
  | { id: string; tokenHash: string; expiresAt: { gt: Date } }
  | { email: string }

export type MemberEmailVerificationTx = {
  $queryRaw: Prisma.TransactionClient["$queryRaw"]
  memberEmailVerification: {
    deleteMany(args: { where: VerificationDeleteWhere }): Promise<{ count: number }>
  }
  user: {
    updateMany(args: {
      where: { id: string; email: string | null }
      data: { email: string }
    }): Promise<{ count: number }>
  }
  passwordResetToken: {
    updateMany(args: {
      where: { userId: string; usedAt: null }
      data: { usedAt: Date }
    }): Promise<{ count: number }>
  }
  auditLog: {
    create(args: {
      data: {
        workshopId: string
        actorUserId: string
        entityType: string
        entityId: string
        action: string
        metadataJson: string
      }
    }): Promise<unknown>
  }
}

/** Servisin kullandığı en küçük Prisma yüzeyi. */
export type MemberEmailVerificationDb = {
  $transaction<T>(fn: (tx: MemberEmailVerificationTx) => Promise<T>): Promise<T>
  memberEmailVerification: {
    findUnique(args: {
      where: { userId: string } | { tokenHash: string }
      select: typeof ROW_SELECT
    }): Promise<StoredMemberEmailVerification | null>
    upsert(args: {
      where: { userId: string }
      create: {
        userId: string
        email: string
        previousEmail: string | null
        tokenHash: string
        expiresAt: Date
        lastSentAt: null
        selfInitiated: boolean
        requestedById: string
      }
      update: {
        email: string
        previousEmail: string | null
        tokenHash: string
        expiresAt: Date
        lastSentAt: null
        selfInitiated: boolean
        requestedById: string
      }
      select: { id: true }
    }): Promise<{ id: string }>
    update(args: {
      where: { id: string }
      data: { tokenHash: string; expiresAt: Date; lastSentAt: null }
    }): Promise<unknown>
    updateMany(args: {
      where: { id: string; tokenHash: string }
      data: { lastSentAt: Date }
    }): Promise<{ count: number }>
    deleteMany(args: { where: VerificationDeleteWhere }): Promise<{ count: number }>
  }
  user: {
    findUnique(args: {
      where: { email: string }
      select: { id: true; workshopId: true }
    }): Promise<{ id: string; workshopId: string } | null>
  }
}

/** Kapsam içinde kullanılan yüzey: okuma, karar ve satır yazımı (posta değil). */
export type MemberEmailVerificationScopedDb = Pick<MemberEmailVerificationDb, "memberEmailVerification" | "user">

/**
 * Okuma + karar + satır yazımını saran kapsam (#1507). Ekip paneli bunu Workshop
 * kilidi alıp aktör/hedef rütbesini yeniden sınayan bir `$transaction` ile verir;
 * verilmezse (kendi profili) doğrudan `db` kullanılır. Posta ve `markSent` her
 * zaman kapsam BİTTİKTEN sonra yapılır: kilit tutulurken e-posta gönderilmez.
 */
export type MemberEmailVerificationScope = <T>(run: (db: MemberEmailVerificationScopedDb) => Promise<T>) => Promise<T>

export type MemberEmailVerificationDeps = {
  db?: MemberEmailVerificationDb
  send?: (params: SystemEmailParams) => Promise<{ ok: boolean }>
  now?: () => Date
  scope?: MemberEmailVerificationScope
}

type Resolved = {
  db: MemberEmailVerificationDb
  send: (params: SystemEmailParams) => Promise<{ ok: boolean }>
  now: () => Date
  scope: MemberEmailVerificationScope
}

function resolveDeps(deps: MemberEmailVerificationDeps): Resolved {
  const db = deps.db ?? prisma
  return {
    db,
    send: deps.send ?? ((params: SystemEmailParams) => sendSystemEmail(params)),
    now: deps.now ?? (() => new Date()),
    scope: deps.scope ?? ((run) => run(db)),
  }
}

function appUrl(): string {
  return (process.env.APP_URL || "http://localhost:3001").replace(/\/$/, "")
}

/**
 * Doğrulamayı kim başlattı (#1449): iş yeri ekip panelinden (`workshop`) ya da
 * kullanıcı kendi profilinden (`self`). Yalnız e-postanın metnini değiştirir.
 */
export type MemberEmailInitiator = "workshop" | "self"

async function deliverVerificationEmail(
  d: Resolved,
  opts: {
    to: string
    token: string
    firstName: string | null
    workshopName: string
    workshopId: string
    replacesEmail: boolean
    initiatedBy?: MemberEmailInitiator
  }
): Promise<boolean> {
  const mail = memberEmailVerificationEmail({
    verifyUrl: buildMemberEmailVerificationUrl(appUrl(), opts.token),
    firstName: opts.firstName ?? undefined,
    workshopName: opts.workshopName,
    replacesEmail: opts.replacesEmail,
    initiatedBy: opts.initiatedBy ?? "workshop",
  })
  try {
    const result = await d.send({
      to: opts.to,
      subject: mail.subject,
      html: mail.html,
      workshopId: opts.workshopId,
      templateKey: "member_email_verification",
      audience: "workshop",
    })
    return result.ok
  } catch {
    return false
  }
}

/**
 * Yalnız gönderim BAŞARILIYSA `lastSentAt` damgalanır: başarısız gönderimden
 * sonra sahip beklemeden yeniden gönderebilmeli. `tokenHash` koşulu, bu arada
 * yeni bir istek token'ı döndürdüyse eski gönderimin damgasını yazmaz.
 */
async function markSent(d: Resolved, id: string, tokenHash: string): Promise<void> {
  await d.db.memberEmailVerification.updateMany({
    where: { id, tokenHash },
    data: { lastSentAt: d.now() },
  })
}

export type MemberEmailVerificationTarget = {
  id: string
  email: string | null
  firstName: string | null
  workshopId: string
}

export type RequestMemberEmailVerificationResult =
  | { status: "sent"; delivered: boolean }
  | { status: "cooldown"; remainingMs: number }

/**
 * Bekleyen doğrulamayı yazar (kullanıcı başına tek satır; yeni istek öncekinin
 * üzerine yazar, eski bağlantı ölür) ve doğrulama e-postasını gönderir.
 *
 * Aynı adres için süresi dolmamış bir satır varsa bu fiilen yeniden gönderimdir:
 * yeniden gönderim bekleme süresi burada da uygulanır ("Farklı adres gir" ile
 * aynı adresi girmek süreyi atlatmasın).
 */
export async function requestMemberEmailVerification(
  opts: {
    user: MemberEmailVerificationTarget
    email: string
    workshopName: string
    /** İsteği açan oturum kullanıcısı (#1484); onayda yetkisi yeniden denetlenir. */
    requestedById: string
    initiatedBy?: MemberEmailInitiator
  },
  deps: MemberEmailVerificationDeps = {}
): Promise<RequestMemberEmailVerificationResult> {
  const d = resolveDeps(deps)
  // Ham token kapsam geri çağrısından dışarı dönmez; yalnız bu kapanışta tutulur.
  let rawToken = ""
  const prepared = await d.scope(async (db) => {
    const existing = await db.memberEmailVerification.findUnique({
      where: { userId: opts.user.id },
      select: ROW_SELECT,
    })
    if (
      existing &&
      existing.email === opts.email &&
      !isMemberEmailVerificationExpired(existing.expiresAt, d.now())
    ) {
      const remainingMs = resendCooldownRemainingMs(existing.lastSentAt, d.now())
      if (remainingMs > 0) return { status: "cooldown" as const, remainingMs }
    }

    const { token, tokenHash } = generateMemberEmailToken()
    rawToken = token
    const data = {
      email: opts.email,
      previousEmail: opts.user.email,
      tokenHash,
      expiresAt: memberEmailVerificationExpiry(d.now()),
      lastSentAt: null,
      selfInitiated: opts.initiatedBy === "self",
      requestedById: opts.requestedById,
    }
    const row = await db.memberEmailVerification.upsert({
      where: { userId: opts.user.id },
      create: { userId: opts.user.id, ...data },
      update: data,
      select: { id: true },
    })
    return { status: "prepared" as const, rowId: row.id, tokenHash }
  })
  if (prepared.status === "cooldown") return prepared

  // Posta kapsam (kilit) bittikten sonra gider.
  const delivered = await deliverVerificationEmail(d, {
    to: opts.email,
    token: rawToken,
    firstName: opts.user.firstName,
    workshopName: opts.workshopName,
    workshopId: opts.user.workshopId,
    replacesEmail: opts.user.email !== null,
    initiatedBy: opts.initiatedBy,
  })
  if (delivered) await markSent(d, prepared.rowId, prepared.tokenHash)
  return { status: "sent", delivered }
}

export type ResendMemberEmailVerificationResult =
  | { status: "not_found" }
  | { status: "cooldown"; remainingMs: number }
  | { status: "stale" }
  | { status: "email_taken"; ownerWorkshopId: string }
  | { status: "revoked" }
  | { status: "sent"; delivered: boolean; email: string }

/**
 * Bekleyen doğrulama için yeni bağlantı gönderir (token ve süre yenilenir).
 *
 * Adres bu arada başka bir hesaba bağlandıysa ya da kullanıcının e-postası
 * değiştiyse bağlantı zaten onaylanamaz — satır silinir, posta gönderilmez.
 */
export async function resendMemberEmailVerification(
  userId: string,
  workshopName: string,
  deps: MemberEmailVerificationDeps = {},
  options: { initiatedBy?: MemberEmailInitiator } = {}
): Promise<ResendMemberEmailVerificationResult> {
  const d = resolveDeps(deps)
  // Ham token kapsam geri çağrısından dışarı dönmez; yalnız bu kapanışta tutulur.
  let rawToken = ""
  // Kapsam içindeki silmeler kalıcı olsun diye uç durumlar fırlatılmaz, döndürülür.
  const prepared = await d.scope(async (db): Promise<
    | Exclude<ResendMemberEmailVerificationResult, { status: "sent" }>
    | { status: "prepared"; row: StoredMemberEmailVerification; tokenHash: string }
  > => {
    const row = await db.memberEmailVerification.findUnique({ where: { userId }, select: ROW_SELECT })
    if (!row) return { status: "not_found" }

    // Onayda zaten reddedilecek bağlantı yeniden postalanmaz (#1484).
    if (rowAuthority(row) === "revoked") {
      await db.memberEmailVerification.deleteMany({ where: { id: row.id } })
      return { status: "revoked" }
    }

    const remainingMs = resendCooldownRemainingMs(row.lastSentAt, d.now())
    if (remainingMs > 0) return { status: "cooldown", remainingMs }

    if ((row.user.email ?? null) !== (row.previousEmail ?? null)) {
      await db.memberEmailVerification.deleteMany({ where: { id: row.id } })
      return { status: "stale" }
    }
    const owner = await db.user.findUnique({
      where: { email: row.email },
      select: { id: true, workshopId: true },
    })
    if (owner && owner.id !== userId) {
      await db.memberEmailVerification.deleteMany({ where: { id: row.id } })
      return { status: "email_taken", ownerWorkshopId: owner.workshopId }
    }

    const { token, tokenHash } = generateMemberEmailToken()
    rawToken = token
    await db.memberEmailVerification.update({
      where: { id: row.id },
      data: { tokenHash, expiresAt: memberEmailVerificationExpiry(d.now()), lastSentAt: null },
    })
    return { status: "prepared", row, tokenHash }
  })
  if (prepared.status !== "prepared") return prepared

  // Posta kapsam (kilit) bittikten sonra gider.
  const { row, tokenHash } = prepared
  const delivered = await deliverVerificationEmail(d, {
    to: row.email,
    token: rawToken,
    firstName: row.user.firstName,
    workshopName,
    workshopId: row.user.workshopId,
    replacesEmail: row.previousEmail !== null,
    initiatedBy: options.initiatedBy,
  })
  if (delivered) await markSent(d, row.id, tokenHash)
  return { status: "sent", delivered, email: row.email }
}

/** Bekleyen doğrulamayı siler; bağlantı hemen ölür. Silinen adresi döner. */
export async function cancelMemberEmailVerification(
  userId: string,
  deps: MemberEmailVerificationDeps = {}
): Promise<{ email: string | null }> {
  const d = resolveDeps(deps)
  return d.scope(async (db) => {
    const row = await db.memberEmailVerification.findUnique({ where: { userId }, select: ROW_SELECT })
    if (!row) return { email: null }
    const { count } = await db.memberEmailVerification.deleteMany({ where: { id: row.id } })
    return { email: count > 0 ? row.email : null }
  })
}

/** Onay sayfası ve onay ucu aynı kararı verir: süre/CAS/tekillik + isteyenin güncel yetkisi (#1484). */
function decideConfirm(
  row: StoredMemberEmailVerification,
  emailOwnerId: string | null,
  now: Date
): ReturnType<typeof evaluateConfirmMemberEmail> {
  const decision = evaluateConfirmMemberEmail({
    row,
    currentUserEmail: row.user.email,
    emailOwnerId,
    now,
  })
  if (decision !== "ok") return decision
  return rowAuthority(row)
}

/** İsteyenin ETKİN yetkisi hedefin atölyesinde yeniden değerlendirilir (#1484). */
function rowAuthority(row: StoredMemberEmailVerification): "ok" | "revoked" {
  const r = row.requestedBy
  return evaluateRequesterAuthority({
    selfInitiated: row.selfInitiated,
    target: { workshopId: row.user.workshopId, role: row.user.role, isActive: row.user.isActive },
    requester: r && {
      isActive: r.isActive,
      workshopId: r.workshopId,
      role: r.role,
      team: r.team,
      memberships: r.memberships,
    },
  })
}

export type MemberEmailVerificationView =
  | { state: ConfirmMemberEmailFailure }
  | {
      state: "valid"
      email: string
      workshopName: string
      username: string | null
      firstName: string | null
      /** Hesabın mevcut adresi bu adresle değişecek mi? (Eski adres açıklanmaz, #1448.) */
      replacesExisting: boolean
    }

/** Doğrulama sayfası için: bağlantı onaylanabilir mi, kime ait? (Yazmaz.) */
export async function loadMemberEmailVerificationByToken(
  token: string,
  deps: MemberEmailVerificationDeps = {}
): Promise<MemberEmailVerificationView> {
  const d = resolveDeps(deps)
  const row = await d.db.memberEmailVerification.findUnique({
    where: { tokenHash: hashMemberEmailToken(token) },
    select: ROW_SELECT,
  })
  if (!row) return { state: "invalid" }
  const owner = await d.db.user.findUnique({
    where: { email: row.email },
    select: { id: true, workshopId: true },
  })
  const decision = decideConfirm(row, owner?.id ?? null, d.now())
  if (decision !== "ok") return { state: decision }
  return {
    state: "valid",
    email: row.email,
    workshopName: row.user.workshop.name,
    username: row.user.username,
    firstName: row.user.firstName,
    replacesExisting: row.previousEmail !== null,
  }
}

export type ConfirmMemberEmailResult =
  | {
      status: "verified"
      userId: string
      workshopId: string
      email: string
      /** Değiştirilen eski adres (ilk eklemede `null`) — eski adrese bildirim için (#1448). */
      previousEmail: string | null
      /** İstek kullanıcının kendi profilinden geldi — sahiplere bildirim için (#1458). */
      selfInitiated: boolean
    }
  | { status: ConfirmMemberEmailFailure }

/**
 * Bağlantıyı onaylar: adresi `User.email`'e taşır ve satırı siler.
 *
 * Tek transaction'da: satır `tokenHash` ile tüketilir (eşzamanlı iki tıklamadan
 * yalnız biri kazanır), kullanıcı karşılaştır-ve-yaz ile güncellenir (istekten
 * beri e-postası değiştiyse yazılmaz), aynı adres için başka üyelerde bekleyen,
 * artık onaylanamayacak satırlar temizlenir ve denetim kaydı yazılır — adres
 * bağlandıktan sonra üyeye hata dönebilecek bir adım kalmaz. Adres bu arada
 * başka hesaba bağlandıysa (`User.email` tekil, P2002) satır silinir.
 */
export async function confirmMemberEmailVerification(
  token: string,
  deps: MemberEmailVerificationDeps = {}
): Promise<ConfirmMemberEmailResult> {
  const d = resolveDeps(deps)
  const tokenHash = hashMemberEmailToken(token)
  const row = await d.db.memberEmailVerification.findUnique({ where: { tokenHash }, select: ROW_SELECT })
  if (!row) return { status: "invalid" }

  const owner = await d.db.user.findUnique({
    where: { email: row.email },
    select: { id: true, workshopId: true },
  })
  const decision = decideConfirm(row, owner?.id ?? null, d.now())
  if (decision === "expired") return { status: "expired" }
  if (decision !== "ok") {
    // Onaylanamayacak satır listede "bekliyor" görünmeye devam etmesin.
    if (decision === "stale" || decision === "email_taken" || decision === "revoked") {
      await d.db.memberEmailVerification.deleteMany({ where: { id: row.id } })
    }
    return { status: decision }
  }

  let outcome: "verified" | "invalid" | "stale"
  try {
    outcome = await d.db.$transaction(async (tx) => {
      // Kilit sırası ekip action'larıyla aynı: ÖNCE Workshop (AuditLog'un FK'sinin
      // işaret ettiği atölye), sonra doğrulama/User satırı — aksi halde eşzamanlı
      // tıklama + yönetici işlemi kilitlenir. Satır kilit altında `tokenHash` +
      // süre koşullu silmeyle yeniden sınanır.
      await lockWorkshopTx(tx, row.user.workshopId)
      const consumed = await tx.memberEmailVerification.deleteMany({
        where: { id: row.id, tokenHash, expiresAt: { gt: d.now() } },
      })
      if (consumed.count === 0) return "invalid"
      const updated = await tx.user.updateMany({
        where: { id: row.userId, email: row.previousEmail },
        data: { email: row.email },
      })
      if (updated.count === 0) return "stale"
      // #1448: adres DEĞİŞTİYSE eski adrese gitmiş, kullanılmamış şifre
      // sıfırlama bağlantıları ölür. İlk eklemede öldürülecek bağlantı yoktur.
      if (row.previousEmail !== null) {
        await tx.passwordResetToken.updateMany({
          where: { userId: row.userId, usedAt: null },
          data: { usedAt: d.now() },
        })
      }
      await tx.memberEmailVerification.deleteMany({ where: { email: row.email } })
      await tx.auditLog.create({
        data: {
          workshopId: row.user.workshopId,
          actorUserId: row.userId,
          entityType: "User",
          entityId: row.userId,
          action: "member_email_verified",
          metadataJson: JSON.stringify(
            {
              email: row.email,
              ...(row.previousEmail !== null ? { previousEmail: row.previousEmail } : {}),
              username: row.user.username,
              ...(row.selfInitiated ? { self: true } : {}),
            }
          ),
        },
      })
      return "verified"
    })
  } catch (e) {
    if (isUniqueConstraintError(e, "email")) {
      await d.db.memberEmailVerification.deleteMany({ where: { id: row.id } })
      return { status: "email_taken" }
    }
    throw e
  }
  if (outcome !== "verified") return { status: outcome }
  return {
    status: "verified",
    userId: row.userId,
    workshopId: row.user.workshopId,
    email: row.email,
    previousEmail: row.previousEmail,
    selfInitiated: row.selfInitiated,
  }
}
