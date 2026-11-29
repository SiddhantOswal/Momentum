import { Card, PageHeader } from "../components/m";
import { useResource } from "../lib/useApp";

type Account = { email: string; role: "operator" | "supervisor" | "manager" };
const ROLE_LABELS: Record<Account["role"], string> = {
  operator: "Operator",
  supervisor: "Supervisor",
  manager: "Manager",
};

export function Settings() {
  const { loading, result } = useResource<{ user: Account }>("/api/auth/me");
  const user = result?.ok ? result.data.user : undefined;

  return (
    <>
      <PageHeader title="Settings" />
      <div className="g">
        <Card title="Account" span={6}>
          {user
            ? <><p>{user.email}</p><p className="mu">{ROLE_LABELS[user.role]}</p></>
            : <p className="mu">{loading ? "Loading account…" : "Account details are unavailable."}</p>}
        </Card>
        <Card title="Admin tools" span={6}>
          <p className="mu">Role management is coming soon.</p>
        </Card>
      </div>
    </>
  );
}
