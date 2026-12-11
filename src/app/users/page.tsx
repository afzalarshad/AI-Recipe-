import { asc } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireArea } from "@/lib/auth";
import ActionForm from "@/components/action-form";
import { createUser, setUserActive } from "../actions";

export const dynamic = "force-dynamic";
const ROLES = ["admin", "manager", "verifier", "packer", "dispatch", "picker", "viewer"];

export default async function UsersPage() {
  await requireArea("users");
  const list = await db.select().from(schema.users).orderBy(asc(schema.users.name));
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Users</h1>
      <div className="card">
        <h2 className="mb-3 font-semibold">Add a person</h2>
        <ActionForm action={createUser} className="grid gap-2 md:grid-cols-5" okText="User added">
          <input name="name" className="input" placeholder="Name" />
          <input name="badge" className="input" placeholder="Badge code (e.g. KF014)" />
          <input name="pin" type="password" inputMode="numeric" className="input" placeholder="PIN (4–8 digits)" />
          <select name="role" className="input">{ROLES.map((r) => <option key={r}>{r}</option>)}</select>
          <button className="btn">Add</button>
        </ActionForm>
      </div>
      <div className="card p-0"><table className="w-full">
        <thead><tr><th className="th">Name</th><th className="th">Badge</th><th className="th">Role</th><th className="th">Status</th><th className="th"></th></tr></thead>
        <tbody>{list.map((u) => (
          <tr key={u.id}>
            <td className="td font-medium">{u.name}</td><td className="td font-mono">{u.badgeCode}</td><td className="td">{u.role}</td>
            <td className="td">{u.active ? "active" : "disabled"}</td>
            <td className="td"><form action={setUserActive.bind(null, u.id, !u.active)}><button className="btn-ghost text-sm">{u.active ? "Disable" : "Enable"}</button></form></td>
          </tr>
        ))}</tbody>
      </table></div>
    </div>
  );
}
