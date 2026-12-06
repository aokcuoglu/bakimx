import { test, expect, describe } from "bun:test"
import { readFileSync } from "node:fs"
import { formatPendingCancellationLines, describeDbTarget, isRealEmailProvider, formatReopenBranchLines, parseReopenBranchArgs, reopenBranchNotifyLines, parseClearCancellationArgs, parsePendingCancellationsArgs, parsePaidPeriodFlags, parseSetAddonsArgs, parseMembershipDriftArgs, parseTechnicianLinkReportArgs, parseTeamLinkReportArgs, parseSyncBranchesArgs, planAddonsChange, resolvePaidPeriod } from "./workshop-admin"

/**
 * `set-plan` ücretli dönem yazabildiğinden beri bu script erişim kapısını
 * (`getPlanState` → `subscription_expired`) doğrudan etkiliyor. Saf ayrıştırma
 * ve dönem hesabı burada kilitleniyor; DB'ye dokunan kısım testin dışında.
 */

const NOW = new Date("2026-08-09T12:00:00.000Z")

describe("parsePaidPeriodFlags", () => {
  test("bayrak yoksa boş seçenek döner", () => {
    expect(parsePaidPeriodFlags([])).toEqual({ options: {}, error: null })
  })

  test("--cycle ve --ends-in birlikte okunur", () => {
    expect(parsePaidPeriodFlags(["--cycle", "yearly", "--ends-in", "3"])).toEqual({
      options: { cycle: "yearly", endsInDays: 3 },
      error: null,
    })
  })

  test("negatif gün kabul edilir (süresi dolmuş aboneliği simüle etmek için)", () => {
    expect(parsePaidPeriodFlags(["--ends-in", "-5"]).options).toEqual({ endsInDays: -5 })
  })

  test("geçersiz cycle reddedilir", () => {
    const r = parsePaidPeriodFlags(["--cycle", "haftalik"])
    expect(r.options).toBeNull()
    expect(r.error).toContain("--cycle")
  })

  test("eksik cycle değeri reddedilir", () => {
    expect(parsePaidPeriodFlags(["--cycle"]).options).toBeNull()
  })

  test("tam sayı olmayan gün reddedilir", () => {
    expect(parsePaidPeriodFlags(["--ends-in", "1.5"]).options).toBeNull()
    expect(parsePaidPeriodFlags(["--ends-in", "yarin"]).options).toBeNull()
  })

  test("bilinmeyen bayrak sessizce yutulmaz", () => {
    const r = parsePaidPeriodFlags(["--period", "1y"])
    expect(r.options).toBeNull()
    expect(r.error).toContain("--period")
  })
})

describe("resolvePaidPeriod", () => {
  test("bayrak yoksa null — dönem alanlarına dokunulmaz", () => {
    expect(resolvePaidPeriod(NOW, {})).toBeNull()
  })

  test("--cycle yearly bir yıl sonrasını yazar", () => {
    const r = resolvePaidPeriod(NOW, { cycle: "yearly" })
    expect(r?.billingCycle).toBe("yearly")
    expect(r?.currentPeriodEnd.toISOString()).toBe("2027-08-09T12:00:00.000Z")
  })

  test("--cycle monthly bir ay sonrasını yazar", () => {
    const r = resolvePaidPeriod(NOW, { cycle: "monthly" })
    expect(r?.currentPeriodEnd.toISOString()).toBe("2026-09-09T12:00:00.000Z")
  })

  test("--ends-in cycle'ın hesabını ezer, cycle etiketi korunur", () => {
    const r = resolvePaidPeriod(NOW, { cycle: "yearly", endsInDays: 3 })
    expect(r?.billingCycle).toBe("yearly")
    expect(r?.currentPeriodEnd.toISOString()).toBe("2026-08-12T12:00:00.000Z")
  })

  test("yalnız --ends-in verilirse cycle monthly'ye düşer", () => {
    const r = resolvePaidPeriod(NOW, { endsInDays: 10 })
    expect(r?.billingCycle).toBe("monthly")
    expect(r?.currentPeriodEnd.toISOString()).toBe("2026-08-19T12:00:00.000Z")
  })

  test("negatif gün geçmişte bir dönem sonu üretir (kilit testi)", () => {
    const r = resolvePaidPeriod(NOW, { endsInDays: -1 })
    expect(r!.currentPeriodEnd.getTime()).toBeLessThan(NOW.getTime())
  })
})

describe("parseSetAddonsArgs", () => {
  test("--apply yoksa kuru çalıştırma (apply=false)", () => {
    expect(parseSetAddonsArgs("vinLookup", []).args).toEqual({ addons: ["vinLookup"], apply: false })
  })

  test("--apply yazımı açar; liste tekilleştirilir ve katalog sırasına girer", () => {
    const r = parseSetAddonsArgs("eInvoice,vinLookup,eInvoice", ["--apply"])
    expect(r.args).toEqual({ addons: ["vinLookup", "eInvoice"], apply: true })
  })

  test("none tüm ek özellikleri kapatır", () => {
    expect(parseSetAddonsArgs("none", ["--apply"]).args).toEqual({ addons: [], apply: true })
  })

  test("bilinmeyen özellik, bilinmeyen bayrak ve eksik liste reddedilir", () => {
    expect(parseSetAddonsArgs("foo", []).args).toBeNull()
    expect(parseSetAddonsArgs("vinLookup", ["--yes"]).error).toContain("--yes")
    expect(parseSetAddonsArgs(undefined, []).args).toBeNull()
  })
})

describe("planAddonsChange", () => {
  test("eklenen ve kaldırılanı ayırır", () => {
    const p = planAddonsChange(["vinLookup", "ocrIntake"], ["ocrIntake", "eInvoice"])
    expect(p.added).toEqual(["eInvoice"])
    expect(p.removed).toEqual(["vinLookup"])
    expect(p.noop).toBe(false)
  })

  test("aynı küme (sıra/bilinmeyen değer fark etmez) = noop", () => {
    expect(planAddonsChange(["eInvoice", "vinLookup", "legacy"], ["vinLookup", "eInvoice"]).noop).toBe(true)
  })
})

describe("parseSyncBranchesArgs", () => {
  test("hesap: varsayılan kuru çalıştırma", () => {
    expect(parseSyncBranchesArgs("w1", [])).toEqual({ args: { target: "w1", apply: false }, error: null })
  })
  test("hesap + --apply", () => {
    expect(parseSyncBranchesArgs("w1", ["--apply"]).args).toEqual({ target: "w1", apply: true })
  })
  test("--all salt-okunur taramadır", () => {
    expect(parseSyncBranchesArgs(undefined, ["--all"]).args).toEqual({ all: true })
  })
  test("--all --apply reddedilir", () => {
    const r = parseSyncBranchesArgs(undefined, ["--all", "--apply"])
    expect(r.args).toBeNull()
    expect(r.error).toContain("Toplu yazım yok")
  })
  test("--all hesapla birlikte reddedilir", () => {
    expect(parseSyncBranchesArgs("w1", ["--all"]).args).toBeNull()
  })
  test("bilinmeyen bayrak ve boş çağrı reddedilir", () => {
    expect(parseSyncBranchesArgs("w1", ["--force"]).error).toContain("Bilinmeyen seçenek")
    expect(parseSyncBranchesArgs(undefined, []).error).toContain("Kullanım")
  })
})

describe("syncBranches kaynak sözleşmesi (#1126)", () => {
  const source = readFileSync(new URL("./workshop-admin.ts", import.meta.url), "utf8")
  const start = source.indexOf("async function syncBranches(")
  const end = source.indexOf("\nasync function ", start + 1)
  const body = source.slice(start, end)

  test("onarım healLapsedBranchTx ile yapılır, toplu eşitleme yardımcısı çağrılmaz", () => {
    expect(start).toBeGreaterThan(-1)
    expect(body).toContain("healLapsedBranchTx")
    expect(body).not.toContain("syncBranchPlanFromAccountTx")
  })
})

describe("parseClearCancellationArgs (#1194)", () => {
  test("anahtar yoksa kullanım hatası", () => {
    const r = parseClearCancellationArgs(undefined, [])
    expect(r.args).toBeNull()
    expect(r.error).toContain("Kullanım: clear-cancellation")
  })

  test("geçersiz anahtar reddedilir", () => {
    const r = parseClearCancellationArgs("eInvoice", [])
    expect(r.args).toBeNull()
    expect(r.error).toContain("Geçersiz iptal anahtarı")
  })

  test("--apply yoksa kuru çalıştırma, varsa uygula", () => {
    expect(parseClearCancellationArgs("multiBranch", [])).toEqual({ args: { key: "multiBranch", apply: false }, error: null })
    expect(parseClearCancellationArgs("vinLookup", ["--apply"])).toEqual({ args: { key: "vinLookup", apply: true }, error: null })
  })

  test("bilinmeyen bayrak reddedilir", () => {
    expect(parseClearCancellationArgs("vinLookup", ["--force"]).error).toBe("Bilinmeyen seçenek: --force")
  })
})

describe("pending-cancellations (#1213)", () => {
  test("argüman: bayraksız = tümü, --due = vadesi geçmişler", () => {
    expect(parsePendingCancellationsArgs([], [])).toEqual({ filter: "all", error: null })
    expect(parsePendingCancellationsArgs([], ["--due"])).toEqual({ filter: "due", error: null })
  })

  test("bilinmeyen bayrak ve konumsal argüman reddedilir", () => {
    expect(parsePendingCancellationsArgs([], ["--apply"]).error).toContain("Bilinmeyen seçenek: --apply")
    expect(parsePendingCancellationsArgs(["x"], []).error).toContain("Beklenmeyen argüman: x")
  })

  test("çıktı: boşsa tek satır; doluysa hesap başlığı, girdi satırı ve toplam", () => {
    expect(formatPendingCancellationLines([])).toEqual(["Bekleyen iptal yok."])
    const lines = formatPendingCancellationLines([
      {
        id: "w1",
        name: "Usta Oto",
        currentPeriodEnd: null,
        rows: [
          {
            key: "multiBranch",
            name: "Ek şube hakkı",
            requestedQuantity: 2,
            effectiveQuantity: 2,
            effectiveAt: new Date("2026-12-01T09:00:00.000Z"),
            requestedAt: new Date("2026-11-01T09:00:00.000Z"),
            requestedByUserId: null,
            state: "due",
            periodExtended: false,
          },
        ],
      },
    ])
    expect(lines[0]).toBe("w1  | Usta Oto")
    expect(lines[1]).toBe("  Ek şube hakkı (2 hak) · Vadesi geçti, uygulanmamıştı · kapanış 2026-12-01")
    expect(lines[2]).toBe("Toplam: 1 hesap, 1 iptal.")
  })

  test("komut salt-okunur: fonksiyon gövdesinde yazma çağrısı yok", () => {
    const src = readFileSync(new URL("./workshop-admin.ts", import.meta.url), "utf8")
    const start = src.indexOf("async function pendingCancellations")
    const body = src.slice(start, src.indexOf("\n}\n", start))
    expect(body).toContain("findMany")
    expect(body).not.toMatch(/\.(create|update|upsert|delete|createMany|updateMany|deleteMany)\(|\$transaction|\$executeRaw/)
  })
})

describe("parseMembershipDriftArgs", () => {
  test("varsayılan kuru çalıştırma", () => {
    expect(parseMembershipDriftArgs([], [])).toEqual({ mode: "dry-run", error: null })
  })
  test("--apply ve --audit modları", () => {
    expect(parseMembershipDriftArgs([], ["--apply"])).toEqual({ mode: "apply", error: null })
    expect(parseMembershipDriftArgs([], ["--audit"])).toEqual({ mode: "audit", error: null })
  })
  test("--audit + --apply, konumsal argüman ve bilinmeyen bayrak reddedilir", () => {
    expect(parseMembershipDriftArgs([], ["--audit", "--apply"]).mode).toBeNull()
    expect(parseMembershipDriftArgs(["w1"], []).mode).toBeNull()
    expect(parseMembershipDriftArgs([], ["--all"]).mode).toBeNull()
  })
})

describe("reopen-branch (#1216)", () => {
  test("argüman: varsayılan kuru çalıştırma, --apply, --no-restore", () => {
    expect(parseReopenBranchArgs("b1", [])).toEqual({ args: { branchId: "b1", restoreAccess: true, apply: false, notify: false }, error: null })
    expect(parseReopenBranchArgs("b1", ["--apply"]).args).toEqual({ branchId: "b1", restoreAccess: true, apply: true, notify: false })
    expect(parseReopenBranchArgs("b1", ["--no-restore", "--apply"]).args).toEqual({ branchId: "b1", restoreAccess: false, apply: true, notify: false })
  })

  test("hedef eksik, e-posta ve bilinmeyen bayrak reddedilir", () => {
    expect(parseReopenBranchArgs(undefined, []).error).toContain("Kullanım: reopen-branch")
    expect(parseReopenBranchArgs("usta@atolye.com", []).error).toContain("e-posta değil")
    expect(parseReopenBranchArgs("b1", ["--force"]).error).toBe("Bilinmeyen seçenek: --force")
  })

  const ok = {
    ok: true as const,
    branchName: "Kadıköy",
    usedAfter: 2,
    limit: 2,
    accountWorkshopId: "acc",
    ownerCount: 1,
    reactivated: { memberships: 2, users: 1, homes: 1, links: 3 },
  }

  test("kuru çalıştırma çıktısı", () => {
    expect(formatReopenBranchLines(ok, { branchId: "b1", apply: false, restoreAccess: true })).toEqual([
      "KURU ÇALIŞTIRMA (yazılmadı): b1 | Kadıköy · hesap acc",
      "Şube hakkı: 1/2 → 2/2",
      "Geri açılacak: 2 üyelik, 1 kullanıcı, 1 ana şubesine dönen kullanıcı, 3 ekip/personel bağı",
      "Sahip erişimi: 1 sahip",
      "Uygulamak için --apply ekleyin.",
      "İş yeri sahibine bildirim gönderilmedi; göndermek için --notify ekleyin.",
    ])
  })

  test("uygulama çıktısı denetim kaydını ve sahipsiz uyarısını gösterir; --no-restore satırı", () => {
    const lines = formatReopenBranchLines({ ...ok, ownerCount: 0 }, { branchId: "b1", apply: true, restoreAccess: false })
    expect(lines[0]).toBe("✅ Şube yeniden açıldı: b1 | Kadıköy · hesap acc")
    expect(
      formatReopenBranchLines(ok, { branchId: "b1", apply: true, restoreAccess: true })
    ).toContain("Geri açıldı: 2 üyelik, 1 kullanıcı, 1 ana şubesine dönen kullanıcı, 3 ekip/personel bağı")
    expect(lines).toContain("Geri açma kapalı (--no-restore): yalnız sahip erişimi")
    expect(lines).toContain("UYARI: hesapta aktif sahip yok; şubeye erişecek kimse kalmaz.")
    expect(lines).toContain("Denetim kaydı: branch_reopened (source: cli)")
    expect(lines).not.toContain("Uygulamak için --apply ekleyin.")
  })

  test("kaynak sözleşmesi: reopenBranchTx, source cli, e-posta yok, şube hakkı kuralı yeniden yazılmaz", () => {
    const src = readFileSync(new URL("./workshop-admin.ts", import.meta.url), "utf8")
    const start = src.indexOf("async function reopenBranchCli")
    const body = src.slice(start, src.indexOf("function fail(", start))
    expect(start).toBeGreaterThan(-1)
    expect(body).toContain("reopenBranchTx(")
    expect(body).toContain('source: "cli"')
    expect(body).toContain("actorUserId: null")
    expect(body).toContain("!args.apply")
    expect(body).not.toContain("sendSystemEmail")
    expect(body).not.toContain("closedAt: null")
    expect(formatReopenBranchLines(ok, { branchId: "b1", apply: false, restoreAccess: true }).join("\n")).toContain("bildirim gönderilmedi")
  })

  test("--notify ayrıştırılır; açıkken 'gönderilmedi' satırı yok (#1466)", () => {
    expect(parseReopenBranchArgs("b1", ["--notify", "--apply"]).args).toEqual({ branchId: "b1", restoreAccess: true, apply: true, notify: true })
    const lines = formatReopenBranchLines(ok, { branchId: "b1", apply: true, restoreAccess: true, notify: true })
    expect(lines.join("\n")).not.toContain("bildirim gönderilmedi")
  })

  describe("reopenBranchNotifyLines", () => {
    const base = { provider: "mock", appUrl: "http://x", dbUrl: "postgresql://u:secret@db.local:5432/q?sslmode=require" }
    const failSend = async () => ({ notified: false as const, reason: "x" })
    const noOwner = async () => ({ email: null, kind: null })
    test("kuru çalıştırma yalnız çözer, göndermez", async () => {
      let resolves = 0
      let sends = 0
      const printed: string[] = []
      const lines = await reopenBranchNotifyLines(
        { ...base, apply: false },
        {
          print: (l) => printed.push(l),
          resolve: async () => {
            resolves++
            return { email: "s@x.com", kind: "owner" as const }
          },
          send: async () => {
            sends++
            return failSend()
          },
        }
      )
      expect(resolves).toBe(1)
      expect(sends).toBe(0)
      expect(lines).toContain("Bildirim (kuru çalıştırma, gönderilmedi): alıcı s@x.com (iş yeri sahibi)")
      expect(printed[0]).toBe("Sağlayıcı: mock · APP_URL: http://x · DB: db.local:5432/q (mock: gerçek e-posta gitmez)")
    })
    test("kuru çalıştırmada alıcı yok", async () => {
      const lines = await reopenBranchNotifyLines({ ...base, apply: false }, { print: () => {}, resolve: noOwner, send: failSend })
      expect(lines).toContain("Bildirim (kuru çalıştırma): alıcı yok")
    })
    test("uygulamada sağlayıcı satırı gönderimden ÖNCE basılır; DB hedefi kimlik bilgisi içermez", async () => {
      const events: string[] = []
      const lines = await reopenBranchNotifyLines(
        { ...base, provider: "resend", apply: true },
        {
          print: (l) => events.push(`print:${l}`),
          resolve: noOwner,
          send: async () => {
            events.push("send")
            return { notified: true as const, to: "w@x.com", recipientKind: "workshop" as const }
          },
        }
      )
      expect(events[0]).toStartWith("print:Sağlayıcı: resend")
      expect(events[1]).toBe("send")
      expect(events[0]).not.toContain("mock")
      for (const secret of ["secret", "u:", "@", "sslmode"]) expect(events[0].replace("@x", "")).not.toContain(secret)
      expect(events[0]).toContain("DB: db.local:5432/q")
      expect(lines).toContain("Bildirim gönderildi: w@x.com (iş yeri e-postası)")
    })
    test("send_failed ve fırlatma uyarı yazar, fırlatmaz", async () => {
      const failed = await reopenBranchNotifyLines(
        { ...base, apply: true },
        { print: () => {}, resolve: noOwner, send: async () => ({ notified: false as const, reason: "send_failed", error: "smtp" }) }
      )
      expect(failed.join("\n")).toContain("UYARI: bildirim gönderilemedi (smtp); yeniden açma geri alınmadı.")
      const thrown = await reopenBranchNotifyLines(
        { ...base, apply: true },
        {
          print: () => {},
          resolve: noOwner,
          send: async () => {
            throw new Error("boom")
          },
        }
      )
      expect(thrown.join("\n")).toContain("UYARI: bildirim gönderilemedi (boom)")
    })
  })

  test("describeDbTarget yalnız host:port/db; ayrıştırılamazsa ?", () => {
    expect(describeDbTarget("postgresql://u:p@h:5433/d?x=1")).toBe("h:5433/d")
    expect(describeDbTarget("postgresql://h/d")).toBe("h/d")
    expect(describeDbTarget("not a url")).toBe("?")
    expect(describeDbTarget(undefined)).toBe("?")
  })

  test("mock notu getEmailProvider kuralını izler: bilinmeyen değer de mock sayılır", () => {
    expect(isRealEmailProvider("resend")).toBe(true)
    expect(isRealEmailProvider("gmail")).toBe(true)
    expect(isRealEmailProvider("mock")).toBe(false)
    expect(isRealEmailProvider("sendgrid")).toBe(false)
  })

  test("kaynak: bildirim işlemden SONRA, yalnız --notify ile, CLI sendSystemEmail çağırmaz (#1466)", () => {
    const src = readFileSync(new URL("./workshop-admin.ts", import.meta.url), "utf8")
    const start = src.indexOf("async function reopenBranchCli")
    const body = src.slice(start, src.indexOf("function fail(", start))
    expect(body.indexOf("prisma.$transaction(")).toBeGreaterThan(-1)
    expect(body.indexOf("prisma.$transaction(")).toBeLessThan(body.indexOf("reopenBranchNotifyLines("))
    expect(body).toContain("args.notify")
    expect(body).not.toContain("sendSystemEmail")
    expect(body).not.toContain("closedAt: null")
  })
})

describe("technician-link-report (#1500)", () => {
  test("argüman ve bayrak almaz; --apply reddedilir", () => {
    expect(parseTechnicianLinkReportArgs([], [])).toEqual({ error: null })
    expect(parseTechnicianLinkReportArgs([], ["--apply"]).error).toContain("Bilinmeyen seçenek: --apply")
    expect(parseTechnicianLinkReportArgs(["x"], []).error).toContain("Beklenmeyen argüman: x")
  })

  test("kaynak: rapor gövdesinde yazma çağrısı yok", () => {
    const src = readFileSync(new URL("./workshop-admin.ts", import.meta.url), "utf8")
    const start = src.indexOf("async function technicianLinkReport")
    const body = src.slice(start, src.indexOf("\nasync function ", start + 1))
    expect(body).toContain("prisma.user.findMany")
    expect(body).not.toMatch(/\.(create|update|upsert|delete)(Many)?\(|\$transaction|\$executeRaw/)
  })
})

describe("team-link-report (#1512)", () => {
  test("argüman ve bayrak almaz; --apply reddedilir", () => {
    expect(parseTeamLinkReportArgs([], [])).toEqual({ error: null })
    expect(parseTeamLinkReportArgs([], ["--apply"]).error).toContain("Bilinmeyen seçenek: --apply")
    expect(parseTeamLinkReportArgs(["x"], []).error).toContain("Beklenmeyen argüman: x")
  })

  test("kaynak: rapor gövdesinde yazma çağrısı yok, son satır sabit", () => {
    const src = readFileSync(new URL("./workshop-admin.ts", import.meta.url), "utf8")
    const start = src.indexOf("async function teamLinkReport")
    const body = src.slice(start, src.indexOf("\nasync function ", start + 1))
    expect(body).toContain("prisma.user.findMany")
    expect(body).toContain("SALT-OKUNUR: ${teams.length} bayat ekip bağı, ${technicians.length} bayat personel bağı.")
    expect(body).not.toMatch(/\.(create|update|upsert|delete)(Many)?\(|\$transaction|\$executeRaw/)
  })
})
