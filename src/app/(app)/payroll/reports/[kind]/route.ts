import { getSession } from "@/lib/auth";
import { csv, isMonth } from "@/lib/payroll";
import { report } from "../data";

export async function GET(req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const s = await getSession();
  if (!s || s.role === "EMPLOYEE" || !s.appKeys.includes("payroll")) return new Response("Not allowed", { status: 403 });
  const { kind } = await params;
  if (kind === "audit" && !["OWNER", "ADMIN", "VIEWER"].includes(s.role)) return new Response("Not allowed", { status: 403 });
  const m = new URL(req.url).searchParams.get("m") ?? "";
  if (!isMonth(m)) return new Response("Bad month", { status: 400 });
  const r = await report(s.org.id, kind, m);
  if (!r) return new Response("Not found", { status: 404 });
  return new Response(csv(r.rows), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${r.name}.csv"`, "cache-control": "no-store" } });
}
