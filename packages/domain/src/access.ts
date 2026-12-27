import { z } from "zod";
import { USER_ROLES, UserSchema, type UserRole } from "./masters";

/**
 * One access model for the whole console (ADR-030): roles, areas for navigation, and an action catalogue with one
 * role matrix. Screens ask `can(user, action)` or `canSee(user, area)`; they never test a role name themselves.
 */

export interface RoleInfo {
  id: UserRole;
  label: string;
  description: string;
}

export const ROLES: readonly RoleInfo[] = [
  { id: "founder", label: "Founder", description: "Sees and decides everything, including prices and who can use the console." },
  { id: "sourcing", label: "Sourcing", description: "Buys: raises orders, runs quotes and samples, matches invoices." },
  { id: "designer", label: "Designer", description: "Approves the first step of a sample, signs off tech packs and asks for materials." },
  { id: "qc", label: "Quality control", description: "Checks what arrives, records inspections and can see the buying records." },
  { id: "finance", label: "Finance", description: "Matches, approves and pays supplier invoices, settles notes, and keeps the books, periods and payment runs." },
  { id: "warehouse", label: "Warehouse", description: "Receives deliveries and sends goods back." },
  { id: "store", label: "Store manager", description: "Runs one store: asks for stock, receives deliveries and counts what is on the shelves." },
  { id: "support", label: "Customer service", description: "Takes and changes customer orders, follows shipments and handles customer returns." },
  { id: "hr", label: "HR", description: "Keeps the staff list, attendance, leave and pay. Sees no buying, stock or money pages." },
  { id: "auditor", label: "Auditor", description: "Reads everything in Buying and Reports and changes nothing." },
];

export const AREAS = [
  { id: "today", label: "Today", roles: ["founder", "sourcing", "designer", "qc", "finance", "warehouse", "store", "support", "hr", "auditor"] },
  { id: "attention", label: "Needs attention", roles: ["founder", "sourcing", "designer", "qc", "finance", "warehouse", "store", "support", "hr", "auditor"] },
  { id: "buying", label: "Buying", roles: ["founder", "sourcing", "designer", "qc", "finance", "warehouse", "auditor"] },
  { id: "stock", label: "Stock", roles: ["founder", "sourcing", "qc", "finance", "warehouse", "store", "support", "auditor"] },
  { id: "warehouse", label: "Warehouse", roles: ["founder", "sourcing", "qc", "warehouse", "auditor"] },
  { id: "making", label: "Making", roles: ["founder", "sourcing", "designer", "qc", "auditor"] },
  { id: "selling", label: "Selling", roles: ["founder", "finance", "warehouse", "store", "support", "auditor"] },
  { id: "money", label: "Money", roles: ["founder", "finance", "auditor"] },
  { id: "staff", label: "Staff", roles: ["founder", "hr", "store"] },
  { id: "payroll", label: "Payroll", roles: ["founder", "hr"] },
  { id: "reports", label: "Reports", roles: ["founder", "sourcing", "finance", "auditor"] },
  { id: "settings", label: "Settings", roles: ["founder", "sourcing", "designer", "qc", "finance", "warehouse", "store", "support", "hr", "auditor"] },
] as const satisfies readonly { id: string; label: string; roles: readonly UserRole[] }[];
export type AreaId = (typeof AREAS)[number]["id"];

const HEAD_OFFICE = ["founder", "sourcing", "finance"] as const;
const BUYERS = ["sourcing", "founder"] as const;
const EVERYONE_BUT_AUDITOR = ["founder", "sourcing", "designer", "qc", "finance", "warehouse"] as const;
const EVERY_WORKING_ROLE = [...EVERYONE_BUT_AUDITOR, "store", "support", "hr"] as const;
const SALARY_KEEPERS = ["founder", "hr"] as const;

export const ACTIONS = [
  { key: "po.raise", area: "buying", label: "Raise and edit purchase orders", description: "Create an order, edit a draft, convert a quote or requisition into one.", roles: BUYERS },
  { key: "po.transition", area: "buying", label: "Move an order along", description: "Send, confirm, ship, close or cancel a purchase order.", roles: BUYERS },
  { key: "po.changePrice", area: "buying", label: "Change a price after the order is sent", description: "Only the founder edits rates on an order that is no longer a draft.", roles: ["founder"] },
  { key: "receipt.post", area: "buying", label: "Record and post a delivery", description: "Write a receipt against an order and post it, which updates the order.", roles: ["sourcing", "founder", "warehouse"] },
  { key: "invoice.match", area: "buying", label: "Record and match supplier invoices", description: "Enter a supplier invoice and run the three-way match.", roles: ["sourcing", "finance", "founder"] },
  { key: "invoice.decide", area: "buying", label: "Approve, hold, release and pay invoices", description: "Decide what happens to a matched invoice, including accepting a difference.", roles: ["finance", "founder"] },
  { key: "return.raise", area: "buying", label: "Raise a return or note", description: "Debit note, credit note request or goods return.", roles: ["sourcing", "founder", "finance", "warehouse"] },
  { key: "return.settle", area: "buying", label: "Acknowledge and settle returns and notes", description: "Record the supplier's acknowledgement and close the note.", roles: ["sourcing", "founder", "finance"] },
  { key: "sample.manage", area: "buying", label: "Manage samples", description: "Mark a sample received and start a new round after a rejection.", roles: BUYERS },
  { key: "sample.approveDesigner", area: "buying", label: "Approve a sample as the designer", description: "The first of the two approvals a sample needs.", roles: ["designer"] },
  { key: "sample.approveFounder", area: "buying", label: "Approve a sample as the founder", description: "The second approval, after the designer's.", roles: ["founder"] },
  { key: "sample.approve", area: "buying", label: "Approve a sample (either step)", description: "Whether the person takes part in sample approval at all.", roles: ["designer", "founder"] },
  { key: "requisition.raise", area: "buying", label: "Raise a requisition", description: "Ask for materials; the person who asked (or the founder) submits and withdraws it.", roles: EVERYONE_BUT_AUDITOR },
  { key: "requisition.approve", area: "buying", label: "Approve, reject and convert requisitions", description: "Decide on a requisition and turn it into a quote request or order.", roles: BUYERS },
  { key: "requisition.override", area: "buying", label: "Submit or withdraw anyone's requisition", description: "The founder can submit or withdraw a requisition that someone else raised.", roles: ["founder"] },
  { key: "quote.manage", area: "buying", label: "Run quote requests", description: "Send a request to suppliers, record their quotes, cancel a request.", roles: BUYERS },
  { key: "quote.award", area: "buying", label: "Award a quote request", description: "Pick the winning supplier and start the order.", roles: BUYERS },
  { key: "supplier.manage", area: "buying", label: "Add, edit, hold and delete suppliers", description: "Keep the supplier list and put a supplier on hold.", roles: BUYERS },
  { key: "supplier.approve", area: "buying", label: "Approve new suppliers", description: "Check the KYC list and allow the first order.", roles: ["founder"] },
  { key: "material.manage", area: "buying", label: "Add and edit materials", description: "Keep the materials list, units, sample rule and preferred supplier.", roles: BUYERS },
  { key: "contract.manage", area: "buying", label: "Add, edit, renew and delete contracts", description: "Keep supplier contracts and renew them before they end.", roles: BUYERS },
  { key: "attention.seeAll", area: "today", label: "See everyone's items on Today and Needs attention", description: "Founder and auditor see what is waiting on every person, not only on themselves.", roles: ["founder", "auditor"] },
  { key: "stock.adjust", area: "stock", label: "Adjust stock", description: "Head office corrects stock counts; warehouse, quality and design do not.", roles: HEAD_OFFICE },
  { key: "style.manage", area: "stock", label: "Add and edit styles", description: "Keep the style list, colours, sizes and prices.", roles: BUYERS },
  { key: "location.manage", area: "stock", label: "Add and edit locations", description: "Keep stores, the warehouse and their zones and bins.", roles: ["founder"] },
  { key: "transfer.request", area: "stock", label: "Ask for stock to be sent", description: "Request a transfer to a store or the warehouse.", roles: ["founder", "sourcing", "warehouse", "store"] },
  { key: "transfer.dispatch", area: "stock", label: "Pick and dispatch a transfer", description: "Pack the goods and send them on their way.", roles: ["founder", "warehouse"] },
  { key: "transfer.receive", area: "stock", label: "Receive a transfer", description: "Count what arrived and report any difference.", roles: ["founder", "warehouse", "store"] },
  { key: "transfer.resolve", area: "stock", label: "Resolve a transfer difference", description: "Account for every missing piece: found, claimed or written off.", roles: ["founder", "warehouse", "store"] },
  { key: "stock.move", area: "stock", label: "Move stock between bins", description: "Move pieces from one bin to another inside one store or warehouse.", roles: ["founder", "warehouse", "store"] },
  { key: "stock.count", area: "stock", label: "Count stock", description: "Run a section or full count and enter what is on the shelves.", roles: ["founder", "warehouse", "store"] },
  { key: "stock.release", area: "stock", label: "Release held or inspected stock", description: "Move goods from awaiting inspection or held to ready to sell.", roles: ["founder", "qc"] },
  { key: "stockLevels.manage", area: "stock", label: "Set minimum and maximum stock", description: "Keep the stock levels that trigger reorder warnings.", roles: BUYERS },
  { key: "users.manage", area: "settings", label: "Manage who can use the console", description: "Add people, change roles, switch accounts off and reset demo passwords.", roles: ["founder"] },
  { key: "approvals.manage", area: "settings", label: "Manage approval rules", description: "Set which orders, templates and work orders need approval, how many levels, and who approves each.", roles: ["founder"] },
  { key: "policy.manage", area: "settings", label: "Change policies", description: "Change the business limits, such as the return window or the invoice difference allowed.", roles: ["founder"] },
  { key: "po.approve", area: "buying", label: "Approve purchase orders", description: "Decide on an order at your level. The level's role must also hold this.", roles: ["founder", "finance"] },
  { key: "template.manage", area: "buying", label: "Add and edit PO templates", description: "Keep the purchase order templates.", roles: ["founder", "sourcing"] },
  { key: "template.approve", area: "buying", label: "Approve PO templates", description: "Decide on a template that is waiting for approval.", roles: ["founder"] },
  { key: "priceList.manage", area: "buying", label: "Manage supplier price lists", description: "Keep the agreed rates per supplier and material.", roles: ["founder", "sourcing"] },
  { key: "order.create", area: "selling", label: "Take an order for a customer", description: "Create a web order on a customer's behalf.", roles: ["founder", "support"] },
  { key: "order.change", area: "selling", label: "Change or cancel an order", description: "Change a size or cancel lines before the order is dispatched.", roles: ["founder", "support"] },
  { key: "order.fulfil", area: "selling", label: "Pick, pack and ship orders", description: "Move an order through picking, packing and dispatch.", roles: ["founder", "warehouse"] },
  { key: "shipment.update", area: "selling", label: "Update a shipment", description: "Record tracking and delivery progress.", roles: ["founder", "warehouse", "support"] },
  { key: "customer.manage", area: "selling", label: "Add and edit customers", description: "Keep customer details, addresses and membership.", roles: ["founder", "support", "store"] },
  { key: "salesReturn.manage", area: "selling", label: "Handle customer returns", description: "Accept a return request and decide the refund.", roles: ["founder", "support"] },
  { key: "salesReturn.inspect", area: "selling", label: "Inspect returned goods", description: "Check returned pieces and put them back on sale or hold them.", roles: ["founder", "warehouse", "store"] },
  { key: "pos.sell", area: "selling", label: "Sell at the till", description: "Ring up a sale in a store.", roles: ["founder", "store"] },
  { key: "till.review", area: "selling", label: "Review till sessions", description: "Check cash counts and close till sessions.", roles: ["founder", "finance"] },
  { key: "techpack.edit", area: "making", label: "Edit tech packs", description: "Keep the tech pack: measurements, materials list, construction notes and artwork.", roles: ["designer", "founder"] },
  { key: "techpack.approve", area: "making", label: "Approve tech packs", description: "Sign off a tech pack so production can start from it.", roles: ["founder"] },
  { key: "production.manage", area: "making", label: "Manage production orders", description: "Raise and move production orders and keep the factory list.", roles: ["sourcing", "founder"] },
  { key: "production.writeOff", area: "making", label: "Write off work in progress", description: "Close a stopped production order as a loss, with a reason; materials can come back to stock.", roles: ["founder"] },
  { key: "inspection.manage", area: "making", label: "Plan inspections", description: "Schedule inspections and decide what happens after a result.", roles: ["qc", "sourcing", "founder"] },
  { key: "inspection.record", area: "making", label: "Record inspection results", description: "Enter what was checked, the defects found and the pass or fail result.", roles: ["qc", "founder"] },
  { key: "inspection.reinspect", area: "making", label: "Re-inspect a failed lot", description: "Start a second inspection after a failed one.", roles: ["qc"] },
  { key: "money.post", area: "money", label: "Post journals", description: "Post and reverse journal entries in the books.", roles: ["finance", "founder"] },
  { key: "journal.control", area: "money", label: "Post to control accounts", description: "Write a manual journal, with a reason, on accounts the system keeps: stock, supplier bills, customer advances, store credit, points and between our companies.", roles: ["founder"] },
  { key: "period.close", area: "money", label: "Close periods", description: "Close an accounting period once its checks pass.", roles: ["finance", "founder"] },
  { key: "period.reopen", area: "money", label: "Reopen periods", description: "Reopen a closed accounting period.", roles: ["founder"] },
  { key: "payment.prepare", area: "money", label: "Prepare payment runs", description: "Group approved payables into a payment run.", roles: ["finance", "founder"] },
  { key: "payment.approve", area: "money", label: "Approve payment runs", description: "Approve a prepared payment run for release.", roles: ["founder", "finance"] },
  { key: "bank.verify", area: "money", label: "Verify bank details", description: "Confirm a supplier's bank details before they are paid.", roles: ["finance", "founder"] },
  { key: "adviser.confirm", area: "money", label: "Confirm adviser entries", description: "Confirm entries the tax or accounts adviser has reviewed.", roles: ["finance", "founder"] },
  { key: "staff.manage", area: "staff", label: "Keep staff records and decide leave", description: "Add and edit staff, correct attendance, decide leave and run trips.", roles: SALARY_KEEPERS },
  { key: "staff.team", area: "staff", label: "Mark attendance and enter claims", description: "Mark attendance, enter leave and claims, and check claims. A store manager does this for their own store.", roles: ["founder", "hr", "store"] },
  { key: "trip.topUp", area: "staff", label: "Raise a trip allowance", description: "Add money to what a trip is allowed to cost.", roles: ["founder"] },
  { key: "pay.manage", area: "payroll", label: "Keep pay and make payroll runs", description: "Set pay and rates, make a payroll run and print payslips.", roles: SALARY_KEEPERS },
  { key: "pay.approve", area: "payroll", label: "Approve and pay payroll", description: "Approve a payroll run, cancel it and mark it paid.", roles: ["founder"] },
  { key: "promotion.manage", area: "selling", label: "Manage promotions", description: "Set up discount codes, offers and price drops.", roles: ["founder"] },
  { key: "case.manage", area: "selling", label: "Handle customer cases", description: "Open, update and close customer service cases.", roles: ["founder", "support"] },
  { key: "audit.view", area: "settings", label: "View the audit trail", description: "Read the audit trail of who changed what.", roles: ["founder", "auditor"] },
  { key: "demo.reset", area: "settings", label: "Reset the demo data", description: "Put every record back to how the demo started.", roles: EVERY_WORKING_ROLE },
] as const satisfies readonly { key: string; area: string; label: string; description: string; roles: readonly UserRole[] }[];
export type ActionKey = (typeof ACTIONS)[number]["key"];

export const USER_STATUSES = ["active", "inactive"] as const;

/** A person who can sign in: the master user plus demo credentials and an on/off switch. */
export const AccountSchema = UserSchema.extend({
  email: z.string().trim().min(1, "Enter an email address").regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a valid email address"),
  password: z.string().refine((v) => v.trim() !== "", "Enter a password"),
  status: z.enum(USER_STATUSES),
  /** The store or warehouse this person works from. */
  locationId: z.string().optional(),
});
export type Account = z.infer<typeof AccountSchema>;

type Who = { role: UserRole; status?: "active" | "inactive" } | null | undefined;

const isActive = (u: Who): u is NonNullable<Who> => !!u && u.status !== "inactive";

/* ---------- editable rights (ADR-229): the matrix above is the default, only differences are stored ---------- */

export const RightSchema = z.object({ role: z.enum(USER_ROLES), kind: z.enum(["area", "action"]), key: z.string(), allowed: z.boolean() });
/** One role's right to see an area or do an action. */
export type Right = z.infer<typeof RightSchema>;

let readOverrides: () => readonly Right[] = () => [];
/** Where `can` and `canSee` read the stored differences from. With no source, the defaults apply. */
export function setOverrideSource(read: () => readonly Right[]): void {
  readOverrides = read;
}

/** The action a person must hold to decide a document of this kind. */
export const APPROVE_ACTION = { po: "po.approve", "work-order": "po.approve", template: "template.approve" } as const;

const SALARIES_ONLY = "Only the founder and HR see salaries.";
const FOUNDER_ONLY = "Only the founder can do this.";
const FIXED_ACTIONS: Record<string, string> = {
  "pay.manage": SALARIES_ONLY,
  "pay.approve": FOUNDER_ONLY,
  "trip.topUp": FOUNDER_ONLY,
  "users.manage": "Only the founder can manage who uses the console.",
  "policy.manage": "Only the founder can change policies.",
  "sample.approve": "Sample approval always takes the designer and then the founder.",
  "sample.approveDesigner": "Sample approval always takes the designer and then the founder.",
  "sample.approveFounder": "Sample approval always takes the designer and then the founder.",
};
const FIXED_AREAS: readonly string[] = ["today", "attention", "settings"];

const catalogue = (kind: Right["kind"], key: string): { label: string; roles: readonly string[] } | undefined =>
  kind === "area" ? AREAS.find((a) => a.id === key) : ACTIONS.find((a) => a.key === key);

/** Why this right is the same whatever is stored, or undefined when it can be edited. */
function fixedProblem(role: string, kind: Right["kind"], key: string): string | undefined {
  if (!ROLES.some((r) => r.id === role)) return "Choose one of the roles.";
  const found = catalogue(kind, key);
  if (!found) return "That right does not exist.";
  if (role === "founder") return "The founder's rights cannot be changed.";
  if (role === "auditor") return "The auditor only reads, so that role's rights cannot be changed.";
  if (kind === "area" && key === "payroll") return SALARIES_ONLY;
  if (kind === "area") return FIXED_AREAS.includes(key) ? `Every role keeps ${found.label}.` : undefined;
  return FIXED_ACTIONS[key];
}

const sameRight = (a: Right, role: string, kind: Right["kind"], key: string) => a.role === role && a.kind === kind && a.key === key;

function holds(rights: readonly Right[], role: string, kind: Right["kind"], key: string): boolean {
  const byDefault = !!catalogue(kind, key)?.roles.includes(role);
  if (fixedProblem(role, kind, key)) return byDefault;
  return rights.find((r) => sameRight(r, role, kind, key))?.allowed ?? byDefault;
}

/** The actions that go off with this change: the action itself, or every action the role holds in the area. */
function actionsTurnedOff(rights: readonly Right[], change: Right) {
  if (change.allowed) return [];
  return ACTIONS.filter((a) => (change.kind === "area" ? a.area === change.key : a.key === change.key) && holds(rights, change.role, "action", a.key));
}

/** Why `change` cannot be made on top of the stored `rights`, or undefined when it can. */
export function rightProblem(
  rights: readonly Right[],
  change: Right,
  rules: readonly { name: string; document: keyof typeof APPROVE_ACTION; levels: readonly UserRole[]; active: boolean }[],
): string | undefined {
  const { role, kind, key, allowed } = change;
  const fixed = fixedProblem(role, kind, key);
  if (fixed) return fixed;
  const label = ROLES.find((r) => r.id === role)!.label;
  const action = kind === "action" ? ACTIONS.find((a) => a.key === key) : undefined;
  if (allowed && action && !holds(rights, role, "area", action.area)) {
    return `${label} does not see ${AREAS.find((a) => a.id === action.area)!.label}; turn that on first.`;
  }
  for (const off of actionsTurnedOff(rights, change)) {
    const rule = rules.find((r) => r.active && APPROVE_ACTION[r.document] === off.key && r.levels.includes(role));
    if (rule) return `${label} approves in rule ${rule.name}; change the rule first.`;
    if (!USER_ROLES.some((r) => r !== role && holds(rights, r, "action", off.key))) {
      return `${label} is the only role with "${off.label}", so it cannot be taken away.`;
    }
  }
  return undefined;
}

/** The stored differences after `change`, which `rightProblem` has allowed. A right back at its default has no row. */
export function applyRight(rights: readonly Right[], change: Right): Right[] {
  const changes: Right[] = [change, ...(change.kind === "area" ? actionsTurnedOff(rights, change).map((a) => ({ ...change, kind: "action" as const, key: a.key })) : [])];
  return changes.reduce<Right[]>(
    (rows, c) => {
      const rest = rows.filter((r) => !sameRight(r, c.role, c.kind, c.key));
      return c.allowed === !!catalogue(c.kind, c.key)?.roles.includes(c.role) ? rest : [...rest, c];
    },
    [...rights],
  );
}

/** Whether this person may do this. Unknown actions, unknown roles, switched-off accounts and no user all say no. */
export function can(user: Who, action: string): boolean {
  return isActive(user) && holds(readOverrides(), user.role, "action", action);
}

/** Whether this person sees this part of the console in the menu. */
export function canSee(user: Who, area: string): boolean {
  return isActive(user) && holds(readOverrides(), user.role, "area", area);
}

/* ---------- managing accounts ---------- */

const activeFounders = (accounts: readonly Pick<Account, "id" | "role" | "status">[]) => accounts.filter((a) => a.role === "founder" && a.status === "active");

/** Why this account cannot be switched off, or undefined when it can: not yourself, and not the last active founder. */
export function deactivateProblem(accounts: readonly Pick<Account, "id" | "role" | "status">[], id: string, actingId: string): string | undefined {
  const target = accounts.find((a) => a.id === id);
  if (!target) return "That person is not in the list.";
  if (id === actingId) return "You cannot switch off your own account.";
  const founders = activeFounders(accounts);
  if (target.role === "founder" && target.status === "active" && founders.length === 1) return "At least one active founder has to stay.";
  return undefined;
}

/** Why this person's role cannot change to `role`; the last active founder keeps the role. */
export function roleChangeProblem(accounts: readonly Pick<Account, "id" | "role" | "status">[], id: string, role: UserRole): string | undefined {
  const target = accounts.find((a) => a.id === id);
  if (!target) return "That person is not in the list.";
  if (!ROLES.some((r) => r.id === role)) return "Choose one of the roles.";
  if (target.role === "founder" && role !== "founder" && target.status === "active" && activeFounders(accounts).length === 1) {
    return "At least one active founder has to stay.";
  }
  return undefined;
}

/** Why a new person cannot be added: the email must be new (any letter case). Field problems come from `AccountSchema`. */
export function emailTaken(accounts: readonly Pick<Account, "id" | "email">[], email: string, exceptId?: string): boolean {
  const wanted = email.trim().toLowerCase();
  return accounts.some((a) => a.email.toLowerCase() === wanted && a.id !== exceptId);
}
