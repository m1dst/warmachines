/** The organiser area (spec 020, contracts/ui.md). Loaded only for organisers; see App.tsx. */
import { Link, matchPath, useRouter } from '../../lib/router.js';
import { Account } from './Account.js';
import { Accounts } from './Accounts.js';
import { Dashboard } from './Dashboard.js';
import { Organisers } from './Organisers.js';

function Page({ path }: { path: string }) {
  if (path === '/organiser') return <Dashboard />;
  if (path === '/organiser/accounts') return <Accounts />;
  const account = matchPath('/organiser/accounts/:id', path);
  if (account && /^\d+$/.test(account.id!)) return <Account key={account.id} id={account.id!} />;
  if (path === '/organiser/organisers') return <Organisers />;
  return (
    <section>
      <h1 tabIndex={-1}>Square not found</h1>
      <p>
        That page is off the board. <Link to="/organiser">Return to the organiser area</Link>.
      </p>
    </section>
  );
}

export default function OrganiserArea() {
  const { path } = useRouter();
  return (
    <>
      <nav className="subnav" aria-label="Organiser area">
        <ul>
          <li>
            <Link to="/organiser">Dashboard</Link>
          </li>
          <li>
            <Link to="/organiser/accounts">Accounts</Link>
          </li>
          <li>
            <Link to="/organiser/organisers">Organisers</Link>
          </li>
        </ul>
      </nav>
      <Page path={path.replace(/\/+$/, '')} />
    </>
  );
}
