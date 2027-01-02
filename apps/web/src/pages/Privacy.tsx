import { AUDIT_RETENTION_DAYS } from '@war-machines/shared';
import { useApp } from '../lib/app-state.js';
import { Link } from '../lib/router.js';

const EMAIL = /([^\s@<>(),;:]+@[^\s@<>(),;:]+\.[a-z]{2,})/i;

/** The club's contact text, with any email address in it as a link. */
function Contact({ text }: { text: string }) {
  return text.split(EMAIL).map((part, i) =>
    i % 2 ? (
      <a key={i} href={`mailto:${part}`}>
        {part}
      </a>
    ) : (
      part
    ),
  );
}

/** Privacy notice (spec 004 FR-434, spec 005 FR-538). Optional services are listed only when this installation uses them. */
export function Privacy() {
  const { config } = useApp();
  if (!config) return <p className="muted">Loading…</p>;
  const months = config.qsoRetentionMonths;
  const membersOnly = config.leaderboardVisibility === 'members';
  return (
    <section className="prose">
      <h1 tabIndex={-1}>Privacy</h1>
      <p>
        {config.clubName} runs this War Machines site and decides how the information on it is used. It is used to run the competition, show its results, keep
        accounts secure{config.analyticsToken ? ', keep the site working and understand how it is used' : ' and keep the site working'}. There is no
        advertising, and the site does not ask for your name, email address or postal address.
      </p>

      {config.privacyLegalBasis ? (
        <>
          <h2>Legal basis</h2>
          <p>{config.privacyLegalBasis}</p>
        </>
      ) : null}

      <h2>What is stored</h2>
      <ul>
        <li>
          <strong>Your account:</strong> your callsign, any other callsigns the organisers link to it, any fog handicap, and when the account was created. Your
          access key and sign-in sessions are stored only as one-way hashes, with the times of each session.
        </li>
        <li>
          <strong>Your contacts that count:</strong> the time, band, mode, worked callsign and locator, and the station callsign you used. Your log is read in
          your browser; the ADIF file itself is never sent or stored.
        </li>
        <li>
          <strong>Your uploads:</strong> the file name, when you uploaded it and how many contacts were accepted.
        </li>
        <li>
          <strong>Your results:</strong> scores, ranks, achievements and certificate details.
        </li>
        <li>
          <strong>A record of account and organiser actions,</strong> such as joining, changing a key or uploading. Some entries include your callsign.
        </li>
        <li>
          <strong>Your network address, scrambled:</strong> a salted hash of your IP address is used to limit repeated attempts to join or sign in.
        </li>
      </ul>
      <p>If someone else uploads a contact with you, your callsign and the locator they logged are stored as part of their contact, even if you do not play.</p>

      <h2>Who can see it</h2>
      <p>
        Callsigns, scores and ranks on the leaderboard are {membersOnly ? 'visible to signed-in members only' : 'public'}. Once a month is final and its fleet
        revealed, the squares each player hit and missed, and their certificate, have the same visibility. Your contacts are never shown to other players.
      </p>
      <p>
        The club&apos;s organisers are members who look after accounts. On this site they can see when you joined and were last signed in, whether you have an
        access key, your other callsigns, any fog handicap, when you uploaded and how many contacts, and your results in finished months. They cannot see your
        access key or your individual contacts. They can suspend, restore or delete an account, sign it out, set a fog handicap and issue a recovery code. Each
        change is recorded with the organiser&apos;s name and a reason that the other organisers can read.
      </p>
      <p>Whoever runs this installation for the club can see everything stored.</p>

      <h2>How long it is kept</h2>
      <ul>
        <li>
          Contacts are deleted automatically about {months} {months === 1 ? 'month' : 'months'} after the month they were played in ends.
        </li>
        <li>Final results and certificates are kept permanently, as the record of the competition.</li>
        <li>Sign-in sessions last 30 days and are deleted about a week after they end. Hashed IP addresses are deleted within about two days.</li>
        <li>The record of actions is deleted after about {AUDIT_RETENTION_DAYS} days, except changes to a month's rules, which name no player.</li>
        <li>Your account and upload history are kept until the organisers remove them.</li>
      </ul>

      <h2>In your browser</h2>
      <p>
        The site sets one cookie, when you sign in, to keep you signed in for up to 30 days. Your browser&apos;s own storage remembers choices such as sound and
        the live heatmap, and what you have already seen on your boards. Your access key is kept there only if you ask the site to remember it; signing out
        removes it.
      </p>

      {config.analyticsToken ? (
        <>
          <h2>Visitor statistics</h2>
          <p>
            This site uses Cloudflare Web Analytics to count visits and see how quickly pages load. Your browser sends Cloudflare the address of each page you
            open, the page you came from, your browser and system type, and loading times. Some page addresses include a player&apos;s callsign, such as a
            certificate link. As with any connection, Cloudflare also receives your IP address. It sets no cookies and stores nothing in your browser. The
            organisers see totals, not individual visitors. A content blocker that stops cloudflareinsights.com turns it off for you, and the site works just
            the same.
          </p>
        </>
      ) : null}

      <h2>Other services</h2>
      <ul>
        <li>
          <strong>Cloudflare</strong> hosts the site and its database, so it handles every request, including your IP address, and keeps short-term technical
          logs.
        </li>
        {config.turnstileSiteKey ? (
          <li>
            <strong>Cloudflare Turnstile</strong> checks that you are not a bot when you join, using information from your browser.
          </li>
        ) : null}
        {config.liveActivityEnabled ? (
          <li>
            <strong>PSKReporter</strong> supplies the live heatmap. Only while you have it switched on, your browser connects to mqtt.pskreporter.info, which
            sees your IP address. Nothing else about you is sent.
          </li>
        ) : null}
      </ul>

      <h2>Your choices</h2>
      <p>
        On your <Link to="/profile">profile</Link> you can download your data or ask for your account to be deleted. When the organisers process a deletion,
        your account, contacts, uploads and certificates are removed, and finished months show &quot;Deleted player&quot; instead of your callsign. Earlier
        entries in the record of actions can still contain your callsign until they are deleted after about {AUDIT_RETENTION_DAYS} days, and backups made before
        then until the organisers delete them.
      </p>
      <p>
        For anything else, including a correction or a contact someone else logged with you, ask the organisers
        {config.clubUrl ? (
          <>
            {' '}
            through the{' '}
            <a href={config.clubUrl} rel="noopener">
              {config.clubName} website
            </a>
          </>
        ) : null}
        . You can also complain to your country&apos;s data protection authority.
      </p>
      {config.privacyContact ? (
        <p>
          <strong>Privacy contact:</strong> <Contact text={config.privacyContact} />
        </p>
      ) : null}
    </section>
  );
}
