/** The organiser area (spec 020, contracts/ui.md). Loaded only for organisers; see App.tsx. */
import { Link, useRouter } from '../../lib/router.js';
import { Organisers } from './Organisers.js';

function Page({ path }: { path: string }) {
  if (path === '/organiser' || path === '/organiser/organisers') return <Organisers />;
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
            <Link to="/organiser/organisers">Organisers</Link>
          </li>
        </ul>
      </nav>
      <Page path={path.replace(/\/+$/, '')} />
    </>
  );
}
