import { Card, PageHeader } from "../components/m";
import { useResource } from "../lib/useApp";

type Account = { email: string };

export function Settings() {
  const { loading, result } = useResource<{ user: Account }>("/api/auth/me");
  const user = result?.ok ? result.data.user : undefined;

  return (
    <>
      <PageHeader title="Settings" />
      <div className="g">
        <Card title="Account" span={6}>
          {user
            ? <><p>{user.email}</p><p className="mu">Full access to your account</p></>
            : <p className="mu">{loading ? "Loading account…" : "Account details are unavailable."}</p>}
        </Card>
      </div>
    </>
  );
}
