import React, { useEffect, useState } from 'react';
import { NikolaChatPanel } from './components/NikolaChatPanel';
import { useLiveTransmission } from './hooks/useLiveTransmission';
import { ensureOperatorShieldSession } from './core/clientShieldSession';

export default function App() {
  const [authorized, setAuthorized] = useState(false);
  const [checking, setChecking] = useState(true);
  const [adminToken, setAdminToken] = useState('');
  const [loginError, setLoginError] = useState('');
  useEffect(() => {
    let active = true;
    const requireAuth = () => { if (active) setAuthorized(false); };
    window.addEventListener('shadow:authentication-required', requireAuth);
    void ensureOperatorShieldSession().then((session) => {
      if (active) { setAuthorized(Boolean(session)); setChecking(false); }
    });
    return () => { active = false; window.removeEventListener('shadow:authentication-required', requireAuth); };
  }, []);
  if (authorized) return <AuthenticatedApp />;
  return (
    <main className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-100 p-6">
      <form className="w-full max-w-sm space-y-4 rounded-xl border border-slate-700 p-6" onSubmit={async (event) => {
        event.preventDefault();
        setChecking(true);
        setLoginError('');
        const session = await ensureOperatorShieldSession('Mateusz Mitek', adminToken);
        setAdminToken('');
        setChecking(false);
        setAuthorized(Boolean(session));
        if (!session) setLoginError('Nie udało się uwierzytelnić. Sprawdź token administratora w Secrets.');
      }}>
        <h1 className="text-xl font-semibold">Shadow — uwierzytelnienie operatora</h1>
        <p className="text-sm text-slate-300">Zdalny dostęp jest chroniony. Ustaw SHADOW_ADMIN_TOKEN w Secrets środowiska i wprowadź jego wartość tutaj.</p>
        <input aria-label="Token administratora" type="password" autoComplete="current-password" className="w-full rounded border border-slate-600 bg-slate-900 p-3" value={adminToken} onChange={(event) => setAdminToken(event.target.value)} />
        {loginError && <p role="alert" className="text-sm text-red-300">{loginError}</p>}
        <button type="submit" disabled={checking || !adminToken.trim()} className="w-full rounded bg-sky-700 p-3 disabled:opacity-50">{checking ? 'Sprawdzanie…' : 'Zaloguj'}</button>
      </form>
    </main>
  );
}


function AuthenticatedApp() {
  const api = useLiveTransmission({ highFreqTelemetry: false });
  return (
    <main className="min-h-dvh lg:h-dvh lg:overflow-hidden bg-[#070b12] text-slate-100 flex flex-col">
      <header className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-slate-800 bg-[#090e17]">
        <div className="min-w-0">
          <h1 className="text-sm font-semibold">Linux_Shadow_SI_VM · Mitek_1</h1>
          <p className="text-xs text-slate-400">Wyłączny kanał rozmowy z Shadow</p>
        </div>
        <span role="status" className="text-xs text-slate-300">
          {api.wsStatus === 'connected' ? 'Backend czatu: połączony' : api.wsStatus === 'connecting' ? 'Backend czatu: łączenie' : 'Backend czatu: ponawianie'}
        </span>
      </header>
      {api.errorMessage && <div role="alert" className="shrink-0 flex items-center justify-between gap-2 bg-rose-950/30 px-4 py-2 text-sm text-rose-200"><span>{api.errorMessage}</span><button type="button" className="underline" onClick={api.clearError}>Zamknij</button></div>}
      <div className="flex-1 min-h-0 min-w-0 flex flex-col w-full max-w-6xl mx-auto">
        <NikolaChatPanel
          chatOnly
          state={api.state}
          linuxVmSubagentStatus={api.linuxVmSubagentStatus}
          chatSending={api.chatSending}
          lucyPolling={api.lucyPolling}
          infraActionBusy={api.infraActionBusy}
          onSendChat={(payload) => api.sendChatMessage({ ...payload, targetAi: 'linux_shadow_si_vm' })}
          onClearChat={api.clearChat}
          onPollLucyNotifications={api.pollLucyNotifications}
          onUpdateLucyNotificationsConfig={api.updateLucyNotificationsConfig}
          onScaleBurst={async () => { await api.updateResources({mode:'dynamic',profile:'burst',simulatedLoadBoost:55,rebalanceNow:true}); }}
          onToggleFailover={async (offline) => { await api.updateVllmHybrid({autoFailover:true,primary:{health:offline?'OFFLINE':'ONLINE'}}); }}
          onSyncSystem={async () => { await api.triggerSync('Synchronizacja systemu z czatu Shadow'); }}
          onRestoreDoubleVpn={async () => { await api.updateDoubleVpn({restoreDoubleVpn:true}); }}
          spontaneousChat={api.spontaneousChat}
          spontaneousTypingReason={api.spontaneousTypingReason}
          spontaneousBusy={api.spontaneousBusy}
          onNudgeSpontaneous={api.nudgeSpontaneousAi}
          onUpdateSpontaneousConfig={api.updateSpontaneousConfig}
          onMarkSpontaneousRead={api.markSpontaneousRead}
          onToggleMessagePin={api.toggleSpontaneousMessagePin}
          onMutateSpontaneousMemory={api.mutateSpontaneousMemory}
        />
      </div>
    </main>
  );
}
