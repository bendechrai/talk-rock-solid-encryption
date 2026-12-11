import { useEffect, useState, type FormEvent } from 'react';
import { takeOver } from './device.ts';
import './remote.css';

/**
 * Press K on any copy of the talk to be asked for the stage key. Giving it makes this browser the
 * presenter's, and the only one: the way to take the talk back from whatever opened it first, or
 * to start presenting on a copy that only a key opens. The key is typed here so that it never
 * sits in the address bar or the history.
 */
export function Claim() {
  const [asking, setAsking] = useState(false);
  const [key, setKey] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setAsking(false); return; }
      if (event.metaKey || event.ctrlKey || event.altKey || (event.key !== 'k' && event.key !== 'K')) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
      event.preventDefault();
      setKey('');
      setProblem(null);
      setAsking(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (!asking) return null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const wrong = await takeOver(key);
    setBusy(false);
    // Start again as the presenter: the simplest way to be sure every part of the page agrees.
    if (wrong === null) window.location.reload();
    else setProblem(wrong);
  };

  return (
    <aside className="claim" role="dialog" aria-label="Present from this browser">
      <form onSubmit={submit}>
        <h2>Present from this browser</h2>
        <label>
          Stage key
          <input type="password" value={key} onChange={(event) => setKey(event.target.value)} autoFocus autoComplete="off" />
        </label>
        {problem && <p role="alert">{problem}</p>}
        <div>
          <button type="button" onClick={() => setAsking(false)}>Cancel</button>
          <button type="submit" className="go" disabled={busy || key === ''}>Present</button>
        </div>
      </form>
    </aside>
  );
}
