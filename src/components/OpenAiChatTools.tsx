import React, { useEffect, useRef, useState } from 'react';
import { shieldFetch } from '../core/clientShieldSession';

const labels = {
  chat: 'Rozmowa',
  vision: 'Analiza obrazu',
  web: 'Wyszukaj w sieci',
  image: 'Wygeneruj obraz',
  transcribe: 'Przepisz nagranie',
  speech: 'Przeczytaj na głos',
};
type Mode = keyof typeof labels;
type Result = { text?: string; media?: string; sources?: Array<{ title: string; url: string }> };
type Status = { configured: boolean; locked: boolean };

function toDataUrl(file: File): Promise<string> {
  const aliases: Record<string, string> = { 'audio/x-wav': 'audio/wav', 'audio/x-m4a': 'audio/mp4' };
  const extension = file.name.split('.').pop()?.toLowerCase();
  const byExt: Record<string, string> = { wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', webm: 'audio/webm', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
  const inferred = extension ? byExt[extension] : undefined;
  const type = aliases[file.type] ?? (file.type && file.type !== 'application/octet-stream' ? file.type : inferred ?? '');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Nie udało się odczytać pliku.'));
    reader.onerror = () => reject(new Error('Nie udało się odczytać pliku.'));
    reader.readAsDataURL(file.slice(0, file.size, type));
  });
}

export function OpenAiChatTools() {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const [mode, setMode] = useState<Mode>('vision');
  const [prompt, setPrompt] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const fileMode = mode === 'vision' || mode === 'transcribe';

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void shieldFetch('/api/chat/openai/status', { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        if (!response.ok) throw new Error('Nie udało się sprawdzić konfiguracji OpenAI.');
        const data = await response.json();
        if (!controller.signal.aborted) setStatus(data);
      })
      .catch(() => { if (!controller.signal.aborted) setError('Nie udało się sprawdzić konfiguracji OpenAI.'); });
    return () => controller.abort();
  }, [open]);
  useEffect(() => () => request.current?.abort(), []);

  const run = async (event: React.FormEvent) => {
    event.preventDefault();
    if (request.current || !status?.configured || status.locked || (fileMode && !file)) return;
    setBusy(true); setError(''); setResult(null);
    const controller = new AbortController();
    request.current = controller;
    try {
      const fileData = fileMode && file ? await toDataUrl(file) : undefined;
      const response = await shieldFetch('/api/chat/openai/run', {
        method: 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, prompt: mode === 'transcribe' ? undefined : prompt, file: fileData }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Nie udało się wykonać żądania.');
      if (!controller.signal.aborted) setResult(data);
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Błąd połączenia.');
    } finally { request.current = null; setBusy(false); }
  };

  return <details onToggle={event => {
    if (event.currentTarget.open) { setStatus(null); setError(''); }
    setOpen(event.currentTarget.open);
  }} className="rounded-xl border border-zinc-700 bg-[#15181f] p-3 text-sm text-zinc-200">
    <summary className="cursor-pointer font-semibold">OpenAI: obraz, rozmowa, wyszukiwanie i głos</summary>
    {open && <div className="mt-3 space-y-3">
      <p className="text-xs text-zinc-400">To osobny panel. Nic nie jest wysyłane automatycznie z czatu Shadow ani z pulpitu VM. Dopiero przycisk wysyła wybrane dane do OpenAI API, rozliczanego osobno od ChatGPT Plus.</p>
      {!status && !error && <p role="status">Sprawdzam konfigurację hosta…</p>}
      {status?.locked && <p role="status">Blokada sieci lub Air-Gap jest aktywny.</p>}
      {status && !status.configured && <p>OpenAI API nie jest włączone. Wyłącznie z ChatGPT Plus możesz analizować obraz w <a className="underline" href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">ChatGPT</a> lub w zalogowanym terminalu Codex: <code>codex --image obraz.png</code>.</p>}
      {status?.configured && !status.locked && <form className="space-y-3" onSubmit={run}>
        <label className="block">Funkcja <select className="ml-2 bg-zinc-900 p-2" value={mode} disabled={busy} onChange={event => {
          setMode(event.target.value as Mode); setPrompt(''); setFile(null); setResult(null); setError('');
        }}>
          {Object.entries(labels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select></label>
        {mode !== 'transcribe' && <label className="block">{mode === 'vision' ? 'Pytanie o obraz (opcjonalne)' : 'Treść'}
          <textarea className="mt-1 block w-full rounded border border-zinc-700 bg-zinc-900 p-2" rows={2} value={prompt} required={mode !== 'vision'} maxLength={mode === 'speech' ? 4000 : 8000} disabled={busy} onChange={event => setPrompt(event.target.value)} />
        </label>}
        {fileMode && <label className="block">{mode === 'vision' ? 'Obraz PNG, JPEG lub WebP' : 'Nagranie MP3, WAV, M4A lub WebM'} (do 5 MiB)
          <input key={mode} className="mt-1 block w-full" type="file" required disabled={busy} accept={mode === 'vision' ? '.png,.jpeg,.jpg,.webp' : '.mp3,.wav,.m4a,.webm'} onChange={event => {
            const picked = event.target.files?.[0] ?? null;
            if (picked && picked.size > 5 * 1024 * 1024) { event.target.value = ''; setFile(null); setError('Plik przekracza 5 MiB.'); }
            else { setFile(picked); setError(''); }
          }} />
        </label>}
        {mode === 'speech' && <p className="text-xs text-zinc-400">Nagranie będzie miało głos syntetyczny.</p>}
        <button type="submit" className="rounded border border-cyan-600 px-3 py-2 disabled:opacity-40" disabled={busy || (fileMode && !file)}>{busy ? 'Przetwarzanie…' : 'Wyślij do OpenAI'}</button>
        {busy && <button className="ml-2 px-2 py-2 underline" type="button" onClick={() => request.current?.abort()}>Anuluj oczekiwanie</button>}
      </form>}
      {error && <p role="alert" className="text-rose-300">{error}</p>}
      {result && <div className="space-y-2" aria-live="polite">
        {result.text && <p className="whitespace-pre-wrap break-words">{result.text}</p>}
        {Boolean(result.sources?.length) && <ul className="list-disc space-y-1 pl-5">{result.sources?.map(source => <li key={source.url}><a href={source.url} target="_blank" rel="noopener noreferrer" className="text-cyan-300 underline">{source.title}</a></li>)}</ul>}
        {result.media?.startsWith('data:image/png;base64,') && <><img src={result.media} alt="Obraz wygenerowany przez OpenAI" className="max-h-80 rounded" /><a className="underline" href={result.media} download="openai-obraz.png">Pobierz PNG</a></>}
        {result.media?.startsWith('data:audio/mpeg;base64,') && <><audio controls src={result.media} /><a className="underline" href={result.media} download="openai-glos.mp3">Pobierz MP3</a></>}
      </div>}
    </div>}
  </details>;
}
