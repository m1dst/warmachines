/**
 * A player's certificate for a finalised battle (spec 016): the certificate itself as an inline SVG,
 * downloads as PDF and PNG, print, a verified note, and every fact again as text. Loaded lazily, so
 * the certificate code and fonts never slow the rest of the site.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CertificateResponse, FleetRevealResponse } from '@war-machines/shared';
import { certificateFileName, gameDisplayName } from '@war-machines/shared';
import { ApiClientError, errorText, get } from '../lib/api.js';
import { useApp } from '../lib/app-state.js';
import { checkFleet } from '../lib/fleet-check.js';
import { Link, useRouter } from '../lib/router.js';
import { layoutCertificate, textWidth, type FleetCheck, type TextEl } from '../lib/certificate/layout.js';
import { CertificateSvg } from '../lib/certificate/render-svg.js';
import { EXPORT, downloadBlob, jpegBytes, pngBlob, renderCanvas, serialiseCertificate } from '../lib/certificate/export.js';
import { buildPdf } from '../lib/certificate/pdf.js';

type Kind = 'pdf' | 'png';

export default function CertificatePage({ id, callsign }: { id: string; callsign: string }) {
  const { config } = useApp();
  const { search } = useRouter();
  const [cert, setCert] = useState<CertificateResponse | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [fleetCheck, setFleetCheck] = useState<FleetCheck>({ state: 'checking' });
  const [producedAt] = useState(() => new Date().toISOString());
  const [busy, setBusy] = useState<Kind | null>(null);
  const [status, setStatus] = useState('');
  const [logoOk, setLogoOk] = useState(true);
  const svgRef = useRef<SVGSVGElement>(null);
  const autoStarted = useRef(false);

  useEffect(() => {
    const ac = new AbortController();
    setCert(null);
    setError(null);
    get<CertificateResponse>(`/games/${id}/certificates/${encodeURIComponent(callsign)}`, ac.signal).then(
      (c) => {
        setCert(c);
        if (!c.game.fleetRevealed) setFleetCheck({ state: 'unrevealed' });
        else
          void get<FleetRevealResponse>(`/games/${id}/fleet`).then(
            async (f) => {
              const r = await checkFleet(c.game, f);
              setFleetCheck(r.ok ? { state: 'verified', committedAt: c.game.committedAt } : { state: 'failed', reason: r.reason });
            },
            () => setFleetCheck({ state: 'failed', reason: 'the revealed fleet could not be loaded.' }),
          );
      },
      (e: unknown) => {
        if ((e as Error).name !== 'AbortError') setError(e);
      },
    );
    return () => ac.abort();
  }, [id, callsign]);

  // Check the club logo loads, so a broken logo falls back to the emblem rather than a hole.
  const logoUrl = config?.clubLogoUrl ?? null;
  useEffect(() => {
    if (!logoUrl) return;
    const img = new Image();
    img.onerror = () => setLogoOk(false);
    img.src = logoUrl;
  }, [logoUrl]);
  const logo = logoUrl && logoOk ? logoUrl : null;

  const clubName = config?.clubName ?? 'War Machines';
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const layout = useMemo(
    () => (cert ? layoutCertificate({ cert, clubName, hasLogo: !!logo, origin, producedAt, fleetCheck }) : null),
    [cert, clubName, logo, origin, producedAt, fleetCheck],
  );

  async function download(kind: Kind) {
    if (!cert || !layout || !svgRef.current || busy) return;
    setBusy(kind);
    setStatus('');
    try {
      const canvas = await renderCanvas(await serialiseCertificate(svgRef.current, logo));
      const name = certificateFileName(cert.callsign, cert.game.id, kind);
      if (kind === 'png') downloadBlob(await pngBlob(canvas), name);
      else {
        const texts = layout.elements
          .filter((e): e is TextEl => e.k === 'text')
          .map((t) => ({
            x: t.x,
            y: t.y,
            size: t.size,
            text: t.text,
            anchor: t.anchor,
            width: t.fit ? t.box : textWidth(t.text, t.face, t.size, t.spacing ?? 0),
            ...(t.rotate ? { rotate: t.rotate } : {}),
          }));
        const pdf = buildPdf({
          jpeg: await jpegBytes(canvas),
          widthPx: EXPORT.w,
          heightPx: EXPORT.h,
          page: { w: 2970, h: 2100 },
          texts,
          info: {
            title: `Certificate of Service: ${cert.callsign}, ${cert.game.name}`,
            author: clubName,
            subject: 'War Machines battle certificate',
            created: producedAt,
          },
        });
        downloadBlob(new Blob([pdf as BlobPart], { type: 'application/pdf' }), name);
      }
      setStatus(`${kind.toUpperCase()} downloaded: ${name}`);
    } catch {
      setStatus(`Could not make the ${kind.toUpperCase()} in this browser. Try again, or download the ${kind === 'pdf' ? 'PNG' : 'PDF'}.`);
    } finally {
      setBusy(null);
    }
  }

  // Profile links ask for a download straight away (?download=pdf|png), once the fleet check has settled.
  const wanted = search.get('download');
  useEffect(() => {
    if (autoStarted.current || !layout || fleetCheck.state === 'checking') return;
    if (wanted === 'pdf' || wanted === 'png') {
      autoStarted.current = true;
      void download(wanted);
    }
  });

  async function copyLink() {
    if (!cert) return;
    try {
      await navigator.clipboard.writeText(`${origin}${cert.path}`);
      setStatus('Link copied.');
    } catch {
      setStatus(`Copy this link: ${origin}${cert.path}`);
    }
  }

  const battle = cert?.game.name ?? gameDisplayName(id);
  const heading = `Certificate: ${cert?.callsign ?? callsign}, ${battle}`;
  const back = (
    <p className="small">
      <Link to={`/history/${id}`}>← Back to {battle}</Link>
    </p>
  );

  if (error) {
    const code = error instanceof ApiClientError ? error.code : null;
    return (
      <section>
        <h1 tabIndex={-1}>{heading}</h1>
        {back}
        {code === 'UNAUTHENTICATED' ? (
          <p className="notice">
            Results are visible to club members only.{' '}
            <Link to={`/signin?next=${encodeURIComponent(`/certificates/${id}/${encodeURIComponent(callsign)}`)}`}>Sign in</Link>.
          </p>
        ) : code === 'FORBIDDEN' ? (
          <p className="notice">
            Certificates are issued once the results are final. <Link to={`/history/${id}`}>See {battle}</Link>.
          </p>
        ) : code === 'NOT_FOUND' ? (
          <p className="notice">
            There is no certificate for {callsign} in {battle}. <Link to={`/history/${id}`}>See the final standings</Link>.
          </p>
        ) : (
          <p className="notice notice--error" role="alert">
            {errorText(error)}
          </p>
        )}
      </section>
    );
  }
  if (!cert || !layout)
    return (
      <section>
        <h1 tabIndex={-1}>{heading}</h1>
        <p className="muted" role="status">
          Loading certificate…
        </p>
      </section>
    );

  return (
    <section className="certificate">
      <h1 tabIndex={-1} id="certificate-heading">
        {heading}
      </h1>
      {back}
      <div className="certificate__actions" role="group" aria-label="Certificate actions">
        <button type="button" className="btn btn--primary" onClick={() => void download('pdf')} disabled={busy === 'pdf'} aria-busy={busy === 'pdf'}>
          {busy === 'pdf' ? 'Making PDF…' : 'Download PDF'}
        </button>
        <button type="button" className="btn" onClick={() => void download('png')} disabled={busy === 'png'} aria-busy={busy === 'png'}>
          {busy === 'png' ? 'Making PNG…' : 'Download PNG'}
        </button>
        <button type="button" className="btn" onClick={() => window.print()}>
          Print
        </button>
        <button type="button" className="btn" onClick={() => void copyLink()}>
          Copy link
        </button>
      </div>
      <p className="small certificate__status" role="status" aria-live="polite">
        {status}
      </p>
      <p className="notice certificate__verified" role="note">
        Verified: this certificate matches the final standings of {cert.game.name} on this site. Certificate number <strong>{cert.number}</strong>.
      </p>
      <div className="certificate__frame">
        <CertificateSvg ref={svgRef} layout={layout} logoHref={logo} labelledBy="certificate-heading" describedBy="certificate-details" />
      </div>
      <h2 id="certificate-details">Certificate details</h2>
      <table className="certificate__facts" aria-labelledby="certificate-details">
        <tbody>
          {layout.facts.map((f, i) => (
            <tr key={`${f.label}-${i}`}>
              <th scope="row">{f.label}</th>
              <td>{f.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
