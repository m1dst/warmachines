import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { isGameId, type VersionResponse } from '@war-machines/shared';
import { utc } from './lib/format.js';
import { AppStateProvider, useApp } from './lib/app-state.js';
import { Link, RouterProvider, matchPath, useRouter } from './lib/router.js';
import { LogoMark } from './components/Art.js';
import { AmbientSound } from './components/AmbientSound.js';
import { Welcome } from './pages/Welcome.js';
import { Join, Recover, SignIn } from './pages/Auth.js';
import { History, HistoryGame, Leaderboard, MyBoard, PlayerBoardPage, UploadPage } from './pages/Game.js';
import { Profile } from './pages/Profile.js';
import { Help } from './pages/Help.js';
import { Options } from './pages/Options.js';
import { Privacy } from './pages/Privacy.js';
import { startAnalytics } from './lib/analytics.js';
import { HandicapBanner } from './components/HandicapBanner.js';

// The certificate page brings its own fonts, QR and PDF code, so it loads only when opened (spec 016).
const CertificatePage = lazy(() => import('./pages/Certificate.js'));
// Only organisers ever load this (spec 020).
const OrganiserArea = lazy(() => import('./pages/organiser/index.js'));

function Routes() {
  const { path } = useRouter();
  const { principal } = useApp();
  // An organiser whose session ends while the area is open is asked to sign in; anyone else sees nothing special.
  const wasOrganiser = useRef(false);
  useEffect(() => {
    if (principal) wasOrganiser.current = !!principal.organiser;
  }, [principal]);
  if (path === '/') return <Welcome />;
  if (path === '/join') return <Join />;
  if (path === '/signin') return <SignIn />;
  if (path === '/recover') return <Recover />;
  if (path === '/upload') return <UploadPage />;
  if (path === '/board') return <MyBoard />;
  if (path === '/leaderboard') return <Leaderboard />;
  if (path === '/history') return <History />;
  const h = matchPath('/history/:id', path);
  if (h && isGameId(h.id!)) return <HistoryGame id={h.id!} />;
  const pb = matchPath('/history/:id/:callsign', path);
  if (pb && isGameId(pb.id!)) return <PlayerBoardPage key={path} id={pb.id!} callsign={pb.callsign!} />;
  const cert = matchPath('/certificates/:id/:callsign', path);
  if (cert && isGameId(cert.id!))
    return (
      <Suspense
        fallback={
          <p className="muted" role="status">
            Loading certificate…
          </p>
        }
      >
        <CertificatePage key={path} id={cert.id!} callsign={cert.callsign!} />
      </Suspense>
    );
  if (path === '/profile') return <Profile />;
  if (path === '/help') return <Help />;
  if (path === '/options') return <Options />;
  if (path === '/privacy') return <Privacy />;
  if (path === '/organiser' || path.startsWith('/organiser/')) {
    if (principal?.organiser)
      return (
        <Suspense
          fallback={
            <p className="muted" role="status">
              Loading the organiser area…
            </p>
          }
        >
          <OrganiserArea />
        </Suspense>
      );
    if (!principal && wasOrganiser.current)
      return (
        <section className="narrow">
          <h1 tabIndex={-1}>Your session has ended</h1>
          <p>
            <Link to={`/signin?next=${encodeURIComponent(path)}`}>Sign in again</Link> to go back to the organiser area.
          </p>
        </section>
      );
  }
  return (
    <section>
      <h1 tabIndex={-1}>Square not found</h1>
      <p>
        That page is off the board. <Link to="/">Return to base</Link>.
      </p>
    </section>
  );
}

function Shell() {
  const { config, version, principal, loading, error, sessionLost, dismissSessionLost } = useApp();
  const [menuOpen, setMenuOpen] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const analyticsToken = config?.analyticsToken;
  useEffect(() => startAnalytics(analyticsToken), [analyticsToken]);
  const showClubLogo = !!config?.clubLogoUrl && !logoFailed;
  const nav = [
    { to: '/board', label: 'My board', auth: true },
    { to: '/upload', label: 'Upload', auth: true },
    { to: '/leaderboard', label: 'Leaderboard' },
    { to: '/history', label: 'History' },
    { to: '/help', label: 'Rules' },
    { to: '/organiser', label: 'Organiser', organiser: true },
  ].filter((n) => (!n.auth || principal) && (!n.organiser || principal?.organiser));
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <div className="brandbar">
          <Link to="/" className="brand" aria-label="War Machines home">
            <LogoMark size={36} />
            <span className="brand__text">
              <span className="brand__name">War Machines</span>
              {!showClubLogo && <span className="brand__club">{config?.clubName ?? ''}</span>}
            </span>
          </Link>
          {showClubLogo ? (
            config!.clubUrl ? (
              <a className="brand__plate" href={config!.clubUrl} rel="noopener" aria-label={`${config!.clubName} website`}>
                <img src={config!.clubLogoUrl!} alt={config!.clubName} onError={() => setLogoFailed(true)} />
              </a>
            ) : (
              <span className="brand__plate">
                <img src={config!.clubLogoUrl!} alt={config!.clubName} onError={() => setLogoFailed(true)} />
              </span>
            )
          ) : null}
        </div>
        <button type="button" className="menu-toggle" aria-expanded={menuOpen} aria-controls="nav" onClick={() => setMenuOpen(!menuOpen)}>
          Menu
        </button>
        <nav id="nav" className={`nav${menuOpen ? ' nav--open' : ''}`} aria-label="Main" onClick={() => setMenuOpen(false)}>
          <ul>
            {nav.map((n) => (
              <li key={n.to}>
                <Link to={n.to}>{n.label}</Link>
              </li>
            ))}
            <li>
              {principal ? (
                <Link to="/profile" className="nav__user">
                  {principal.callsign}
                </Link>
              ) : (
                <Link to="/signin" className="nav__user">
                  Sign in
                </Link>
              )}
            </li>
          </ul>
        </nav>
      </header>
      {sessionLost ? (
        <div className="banner" role="alert">
          Your session has expired. <Link to="/signin">Sign in again</Link> with your callsign and access key.{' '}
          <button type="button" className="linkbtn" onClick={dismissSessionLost}>
            Dismiss
          </button>
        </div>
      ) : null}
      <HandicapBanner principal={principal} />
      <main id="main" className="main">
        {loading ? (
          <p className="muted" role="status">
            Establishing radio contact…
          </p>
        ) : error ? (
          <div className="notice notice--error" role="alert">
            <h1 tabIndex={-1}>Cannot reach the server</h1>
            <p>{error}</p>
          </div>
        ) : (
          <Routes />
        )}
      </main>
      <footer className="footer">
        <p>
          War Machines, an amateur radio club competition, free for non-commercial use. Game design and website by{' '}
          <a href="https://github.com/m1dst/warmachines" rel="noopener">
            M1DST
          </a>
          . Times in UTC. Map data: Natural Earth (public domain). <Link to="/help">Rules</Link> · <Link to="/options">Game options</Link> ·{' '}
          <Link to="/privacy">Privacy</Link>
        </p>
        <p className="footer__club">
          Would your club like to play War Machines? Email M1DST at{' '}
          <a href="mailto:james@m1dst.co.uk?subject=War%20Machines%20for%20our%20club">james@m1dst.co.uk</a>.
        </p>
        {version ? <VersionLine version={version} /> : null}
      </footer>
      <AmbientSound />
    </>
  );
}

export function App() {
  return (
    <RouterProvider>
      <AppStateProvider>
        <Shell />
      </AppStateProvider>
    </RouterProvider>
  );
}

/** "Version 1.0.35 (844d634) · built 2026-11-27 18:00 UTC"; the short code links to that commit. */
function VersionLine({ version }: { version: VersionResponse }) {
  const sha = /^[0-9a-f]{7,40}(?=-|$)/.exec(version.build)?.[0];
  return (
    <p className="footer__version">
      Version {version.version}
      {sha ? (
        <>
          {' '}
          (
          <a href={`https://github.com/m1dst/warmachines/commit/${sha}`} rel="noopener">
            {sha}
          </a>
          )
        </>
      ) : null}
      {version.builtAt ? ` · built ${utc(version.builtAt)}` : ''}
    </p>
  );
}
