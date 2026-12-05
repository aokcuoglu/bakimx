import { z } from "zod/v4"

/** RFC 5321'in adres üst sınırı; `User.email` için yeterli ve taşmayı önler. */
export const MEMBER_EMAIL_MAX_LENGTH = 254

/**
 * Üye e-postası doğrulama bağlantısının ömrü, gün (#1447). İstemci kopyası da
 * bunu gösterir; bu yüzden `node:crypto` içeren sunucu modülünde değil burada.
 */
export const MEMBER_EMAIL_VERIFICATION_TTL_DAYS = 7

/**
 * Kullanıcı adıyla açılmış (e-postasız) üyeye e-posta ekleme (#1442).
 *
 * Diyalog ve sunucu action'ı aynı şemayı kullanır: değer önce trim'lenip küçük
 * harfe çevrilir, sonra biçim ve uzunluk denetlenir — `User.email` global tekil
 * olduğu için büyük/küçük harf farkı ayrı bir hesap gibi görünmemeli.
 */
export const addMemberEmailSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "E-posta adresi zorunludur")
    .max(MEMBER_EMAIL_MAX_LENGTH, `E-posta en fazla ${MEMBER_EMAIL_MAX_LENGTH} karakter olabilir`)
    .pipe(z.email("Geçerli bir e-posta adresi giriniz")),
})

export type AddMemberEmailFormValues = z.infer<typeof addMemberEmailSchema>

/**
 * Kullanıcının kendi e-postasını profilden eklemesi (#1449). Adres kuralı ekip
 * paneliyle aynı; ek olarak mevcut şifre yeniden sorulur — açık kalmış bir
 * oturumu ele geçiren biri hesaba kendi adresini bağlayıp şifre sıfırlamayla
 * hesabı devralamasın.
 */
export const addOwnEmailSchema = addMemberEmailSchema.extend({
  currentPassword: z.string().min(1, "Mevcut şifre gerekli"),
})

export type AddOwnEmailFormValues = z.infer<typeof addOwnEmailSchema>
