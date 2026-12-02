import { followUrl, onlyLocal, typedAddress } from './link.ts';
import { QrCode } from './QrCode.tsx';
import './remote.css';

/**
 * Shown on the stage for the room to scan: the talk on their own screen, kept in step with the
 * stage. The code holds the follow token, which only listens, so it is safe to put on a projector.
 *
 * It normally covers the slide. `beside` is for the title slide while people come in: the code
 * takes the right half of the stage, in place of the drawing, and the title stays up.
 */
export function AudienceCode({ follow, beside = false }: { follow: string; beside?: boolean }) {
  return (
    <aside className={beside ? 'audience-code beside' : 'audience-code'}>
      <QrCode text={followUrl(follow)} label="QR code for following the talk" />
      <div className="audience-code-text">
        <h2>Follow along</h2>
        {!beside && <p>Scan for these slides on your own screen, in step with mine.</p>}
        <p className="audience-code-typed">Or type <b>{typedAddress()}</b></p>
        {onlyLocal() && (
          <p className="audience-code-warning" data-presenter>
            This address only works on this computer. Open the talk by an address the room can reach.
          </p>
        )}
      </div>
    </aside>
  );
}
