import { z } from "zod";
import { localToday } from "../dates";

/** Demo one-time code; nothing is really sent. */
export const DEMO_OTP = "246810";

/** Placeholder values, ENZI to decide (13.3, 13.4, 13.5, 13.8). */
export const LOYALTY_RULES = {
  label: "ENZI to decide",
  /** One point is worth this many rupees. */
  pointValue: 1,
  /** Points earned on an order are multiplied by this for the Founding tier. */
  foundingEarnMultiplier: 2,
  expiryMonths: 12,
  /** The first this-many members are Founding members. */
  launchOfferMembers: 500,
} as const;

export const MEMBER_TIERS = ["member", "founding"] as const;
export const CHANNELS = ["whatsapp", "email"] as const;
export type Channel = (typeof CHANNELS)[number];

export const AddressSchema = z.object({
  name: z.string().min(1),
  line: z.string().min(1),
  city: z.string().min(1),
  stateCode: z.string().regex(/^[A-Z]{2}$/, "Use the 2-letter state code"),
  pin: z.string().regex(/^\d{6}$/, "PIN is 6 digits"),
});
export type Address = z.infer<typeof AddressSchema>;

export const MemberSchema = z.object({
  joinedAt: z.string().min(1),
  via: z.enum(["online", "store"]),
  otpVerifiedAt: z.string().min(1),
  tier: z.enum(MEMBER_TIERS),
  consent: z.object({ whatsapp: z.boolean(), email: z.boolean() }),
  preferredChannel: z.enum(CHANNELS),
  /** Month and day of birth, "MM-DD" (02-29 allowed). */
  birthday: z
    .string()
    .regex(/^\d{2}-\d{2}$/)
    .refine((v) => {
      const [m, d] = v.split("-").map(Number) as [number, number];
      return m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(2024, m, 0)).getUTCDate();
    }, "Use a real month and day as MM-DD")
    .optional(),
});
export type Member = z.infer<typeof MemberSchema>;

export const CustomerSchema = z.object({
  id: z.string().min(1),
  /** +91 followed by 10 digits. */
  phone: z.string().regex(/^\+91\d{10}$/),
  name: z.string().optional(),
  email: z.string().email().optional(),
  addresses: z.array(AddressSchema),
  member: MemberSchema.optional(),
});
export type Customer = z.infer<typeof CustomerSchema>;

/** "+91 98200-12345", "098200 12345" and "9820012345" all become "+919820012345"; null when not a 10-digit Indian number. */
export function normalisePhone(raw: string): string | null {
  let s = raw.replace(/[\s\-()]/g, "");
  if (s.startsWith("+91")) s = s.slice(3);
  else if (s.startsWith("0")) s = s.slice(1);
  return /^\d{10}$/.test(s) ? `+91${s}` : null;
}

export type CustomerResult<T> = ({ ok: true } & T) | { ok: false; error: string };

/** The customer with this phone, or a new guest (not added to the list: the caller stores it). */
export function findOrCreateByPhone(
  list: readonly Customer[],
  phone: string,
): CustomerResult<{ customer: Customer; created: boolean }> {
  const p = normalisePhone(phone);
  if (!p) return { ok: false, error: "Enter a 10-digit Indian mobile number" };
  const found = list.find((c) => c.phone === p);
  if (found) return { ok: true, customer: found, created: false };
  return { ok: true, customer: { id: `cus-${p.slice(3)}`, phone: p, addresses: [] }, created: true };
}

/** "MM-DD" from a typed day and month number; blank for both is no birthday; 29 Feb is allowed. */
export function parseBirthday(day: string, month: string): { ok: true; birthday?: string } | { ok: false; error: string } {
  if (day.trim() === "" && month.trim() === "") return { ok: true };
  if (day.trim() === "" || month.trim() === "") return { ok: false, error: "Give both the day and the month of the birthday." };
  if (!/^\d{1,2}$/.test(day.trim()) || !/^\d{1,2}$/.test(month.trim())) return { ok: false, error: "That day does not exist in that month." };
  const d = Number(day);
  const m = Number(month);
  const value = `${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  if (!Number.isInteger(d) || !Number.isInteger(m) || !MemberSchema.shape.birthday.safeParse(value).success) return { ok: false, error: "That day does not exist in that month." };
  return { ok: true, birthday: value };
}

/** True when `today` (local YYYY-MM-DD) is in the member's birthday month. */
export const inBirthdayMonth = (birthday: string | undefined, today: string) => birthday !== undefined && birthday.slice(0, 2) === today.slice(5, 7);

export type EnrolInput = {
  via: Member["via"];
  consent: Member["consent"];
  preferredChannel: Member["preferredChannel"];
  birthday?: string;
  /** How many members exist already; decides the Founding tier. */
  memberCount: number;
  now?: Date;
};

export function enrol(customer: Customer, otp: string, input: EnrolInput): CustomerResult<{ customer: Customer }> {
  if (!Number.isInteger(input.memberCount) || input.memberCount < 0) return { ok: false, error: "Member count must be a whole number, zero or more" };
  if (customer.member) return { ok: false, error: "Already a member" };
  if (otp !== DEMO_OTP) return { ok: false, error: "The code is not right" };
  const today = localToday(input.now);
  const member: Member = {
    joinedAt: today,
    via: input.via,
    otpVerifiedAt: today,
    tier: input.memberCount < LOYALTY_RULES.launchOfferMembers ? "founding" : "member",
    consent: input.consent,
    preferredChannel: input.preferredChannel,
    ...(input.birthday ? { birthday: input.birthday } : {}),
  };
  return { ok: true, customer: { ...customer, member } };
}
