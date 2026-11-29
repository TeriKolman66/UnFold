import { useEffect, useState } from 'react';
import { formatTelegramOutput, parseTelegramExport, type TelegramExport } from '../lib/telegramExport';
import { telegramRequest, type TelegramChat, type TelegramProfile } from '../lib/telegramClient';
import { Modal } from './Modal';

interface Preset { id: string; name: string; profile: string; sourceId: string; sourceTitle: string; filter: string; limit: number; mode?: 'live' | 'export' }
const presetKey = 'unfold:telegram-presets:v1';
function readPresets(): Preset[] {
  try { const value: unknown = JSON.parse(localStorage.getItem(presetKey) ?? '[]'); return Array.isArray(value) ? value.filter((item): item is Preset => typeof item?.id === 'string' && typeof item?.name === 'string') : []; }
  catch { return []; }
}
const maskedPhone = (phone: string) => phone.length > 4 ? `${'*'.repeat(Math.max(0, phone.length - 4))}${phone.slice(-4)}` : phone;

export function TelegramWorkspace({ onClose, onCreate }: { onClose: () => void; onCreate: (title: string, body: string) => void }) {
  const [tab, setTab] = useState<'presets' | 'accounts' | 'sources'>('presets');
  const [presets, setPresets] = useState(readPresets);
  const [archive, setArchive] = useState<TelegramExport | null>(null);
  const [selected, setSelected] = useState('');
  const [filter, setFilter] = useState('');
  const [limit, setLimit] = useState(200);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [profiles, setProfiles] = useState<TelegramProfile[]>([]);
  const [accountName, setAccountName] = useState('');
  const [apiId, setApiId] = useState('');
  const [apiHash, setApiHash] = useState('');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [loginStage, setLoginStage] = useState<'details' | 'code' | 'password'>('details');
  const [delivery, setDelivery] = useState('');
  const [nextDelivery, setNextDelivery] = useState('');
  const [resendAfter, setResendAfter] = useState(0);
  const [clock, setClock] = useState(() => Math.floor(Date.now() / 1000));
  const [qrImage, setQrImage] = useState('');
  const [qrStage, setQrStage] = useState<'idle' | 'waiting' | 'expired' | 'password'>('idle');
  const [liveProfile, setLiveProfile] = useState('');
  const [chats, setChats] = useState<TelegramChat[]>([]);
  const [liveChat, setLiveChat] = useState('');
  const [liveMessages, setLiveMessages] = useState<import('../lib/telegramExport').TelegramMessage[]>([]);
  const [mode, setMode] = useState<'live' | 'export'>('live');
  const [pendingPreset, setPendingPreset] = useState<Preset | null>(null);
  const source = archive?.sources.find((item) => item.id === selected);
  const filtered = source ? { ...source, messages: source.messages.filter((item) => `${item.author} ${item.text}`.toLocaleLowerCase().includes(filter.toLocaleLowerCase().trim())) } : null;
  const liveSource = chats.find((item) => item.id === liveChat);
  const liveFiltered = { id: liveChat, title: liveSource?.title ?? 'Telegram chat', type: liveSource?.kind ?? 'chat', messages: liveMessages.filter((item) => `${item.author} ${item.text}`.toLocaleLowerCase().includes(filter.toLocaleLowerCase().trim())) };
  useEffect(() => { const timer = window.setInterval(() => setClock(Math.floor(Date.now() / 1000)), 1000); return () => window.clearInterval(timer); }, []);
  useEffect(() => {
    if (qrStage !== 'waiting' || !accountName) return;
    const timer = window.setInterval(() => { void telegramRequest({ action: 'qr_status', name: accountName }).then(async (reply) => {
      if (reply.stage === 'ready') { setQrStage('idle'); setQrImage(''); setLoginStage('details'); const fresh = await telegramRequest({ action: 'profiles' }); setProfiles(fresh.profiles ?? []); setLiveProfile(accountName); }
      if (reply.stage === 'password') { setQrStage('password'); setLoginStage('password'); }
      if (reply.stage === 'expired' || reply.stage === 'error') { setQrStage('expired'); setQrImage(''); if (reply.error) setError(reply.error); }
    }).catch((cause) => setError(cause instanceof Error ? cause.message : 'QR status unavailable')); }, 2000);
    return () => window.clearInterval(timer);
  }, [qrStage, accountName]);

  useEffect(() => { void telegramRequest({ action: 'profiles' }).then((reply) => { setProfiles(reply.profiles ?? []); setLiveProfile(reply.profiles?.find((item) => item.authorized)?.name ?? ''); }).catch((cause) => setError(cause instanceof Error ? cause.message : 'Telegram unavailable')); }, []);
  const run = async (request: Record<string, unknown>) => {
    setBusy(true); setError('');
    try { return await telegramRequest(request); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Telegram request failed'); return null; }
    finally { setBusy(false); }
  };
  const startLogin = async () => {
    const reply = await run({ action: 'start', name: accountName, apiId: Number(apiId), apiHash, phone });
    if (reply?.stage === 'code') { setLoginStage('code'); setDelivery(reply.delivery ?? ''); setNextDelivery(reply.nextDelivery ?? ''); setResendAfter(reply.resendAfter ?? 0); setProfiles(reply.profiles ?? profiles); }
    if (reply?.stage === 'ready') { setProfiles(reply.profiles ?? []); setLiveProfile(accountName); setApiHash(''); }
  };
  const finishLogin = async () => {
    const reply = await run({ action: 'finish', name: accountName, code, password });
    if (reply?.stage === 'password') setLoginStage('password');
    if (reply?.stage === 'ready') { setProfiles(reply.profiles ?? []); setLiveProfile(accountName); setLoginStage('details'); setQrStage('idle'); setQrImage(''); setApiHash(''); setCode(''); setPassword(''); }
  };
  const resendCode = async () => {
    const reply = await run({ action: 'resend', name: accountName });
    if (reply?.stage === 'code') { setDelivery(reply.delivery ?? ''); setNextDelivery(reply.nextDelivery ?? ''); setResendAfter(reply.resendAfter ?? 0); setProfiles(reply.profiles ?? profiles); }
  };
  const requestSavedCode = async (profileName: string) => {
    setAccountName(profileName);
    const reply = await run({ action: 'restart', name: profileName });
    if (reply?.stage === 'code') { setLoginStage('code'); setDelivery(reply.delivery ?? ''); setNextDelivery(reply.nextDelivery ?? ''); setResendAfter(reply.resendAfter ?? 0); setProfiles(reply.profiles ?? profiles); }
    if (reply?.stage === 'ready') { setProfiles(reply.profiles ?? profiles); setLiveProfile(profileName); setLoginStage('details'); }
  };
  const startQr = async (profileName: string) => {
    setAccountName(profileName);
    const reply = await run({ action: 'qr_start', name: profileName });
    if (reply?.stage === 'waiting' && reply.url) {
      const { default: QRCode } = await import('qrcode');
      setQrImage(await QRCode.toDataURL(reply.url, { margin: 2, width: 220 }));
      setQrStage('waiting');
    } else if (reply?.error) setError(reply.error);
  };
  const loadChats = async (profile = liveProfile) => {
    const reply = await run({ action: 'chats', name: profile });
    if (reply?.chats) { setChats(reply.chats); setLiveChat(reply.chats[0]?.id ?? ''); setLiveMessages([]); setMode('live'); }
  };
  const fetchMessages = async () => {
    const reply = await run({ action: 'messages', name: liveProfile, chatId: liveChat, limit });
    if (reply?.messages) setLiveMessages(reply.messages);
  };

  const load = async (file?: File) => {
    if (!file) return;
    setError('');
    if (file.size > 25 * 1024 * 1024) { setError('This JSON export is over 25 MB. Export a smaller chat.'); return; }
    try {
      const parsed = parseTelegramExport(JSON.parse(await file.text()));
      const savedSource = pendingPreset && parsed.sources.find((item) => item.id === pendingPreset.sourceId && item.title === pendingPreset.sourceTitle);
      setArchive(parsed); setSelected(savedSource?.id ?? parsed.sources[0].id); setTab('sources'); setMode('export');
      if (pendingPreset && !savedSource) setError('Saved source was not found in this export; choose another chat.');
      setPendingPreset(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not read the export.'); }
  };
  const savePreset = () => {
    if (!name.trim() || (mode === 'live' ? !liveSource : !archive || !source)) return;
    const next = [...presets, { id: crypto.randomUUID(), name: name.trim(), profile: mode === 'live' ? liveProfile : archive!.profile, sourceId: mode === 'live' ? liveChat : source!.id, sourceTitle: mode === 'live' ? liveSource!.title : source!.title, filter, limit, mode }];
    localStorage.setItem(presetKey, JSON.stringify(next)); setPresets(next); setName(''); setTab('presets');
  };
  const applyPreset = (preset: Preset) => {
    setFilter(preset.filter); setLimit(preset.limit); setTab('sources');
    if (preset.mode === 'live') {
      setMode('live'); setLiveProfile(preset.profile); setLiveChat(preset.sourceId); setLiveMessages([]);
      void loadChats(preset.profile).then(() => setLiveChat(preset.sourceId));
      return;
    }
    setMode('export');
    const found = archive?.sources.find((item) => item.id === preset.sourceId && item.title === preset.sourceTitle);
    if (found) { setSelected(found.id); setError(''); }
    else { setPendingPreset(preset); setError('Load a fresh JSON export containing this source to use the preset.'); }
  };
  const removePreset = (id: string) => {
    const next = presets.filter((item) => item.id !== id);
    localStorage.setItem(presetKey, JSON.stringify(next)); setPresets(next);
  };
  const createOutput = () => {
    const target = mode === 'live' ? liveFiltered : filtered;
    if (!target?.messages.length) return;
    const output = formatTelegramOutput(target, limit);
    onCreate(`Telegram · ${target.title}`, `Profile: ${mode === 'live' ? liveProfile : archive?.profile}\nSource: ${target.title}\nFilter: ${filter || 'none'}\nMessages: ${Math.min(limit, target.messages.length)}\n\n${output}`);
    onClose();
  };

  return <Modal title="Telegram parser" onClose={onClose} wide><div className="telegram-workspace">
    <nav className="telegram-tabs"><button className={tab === 'presets' ? 'active' : ''} onClick={() => setTab('presets')}>Presets</button><button className={tab === 'accounts' ? 'active' : ''} onClick={() => setTab('accounts')}>Accounts</button><button className={tab === 'sources' ? 'active' : ''} onClick={() => setTab('sources')}>Sources & output</button></nav>
    {error && <p className="telegram-error" role="alert">{error}</p>}
    {tab === 'presets' && <section><h3>Saved parser setups</h3><p className="telegram-muted">A preset remembers the profile name, source, text filter and output size. Load a current JSON export before running it.</p>{presets.length ? presets.map((preset) => <div className="telegram-row" key={preset.id}><div><strong>{preset.name}</strong><small>{preset.profile} · {preset.sourceTitle} · {preset.filter || 'No filter'}</small></div><button onClick={() => applyPreset(preset)}>Use</button><button aria-label={`Delete ${preset.name}`} onClick={() => removePreset(preset.id)}>Delete</button></div>) : <p className="telegram-muted">No presets yet. Import a source and save your first setup.</p>}</section>}
    {tab === 'accounts' && <section><h3>Accounts</h3><p className="telegram-muted">Add a Telegram account with your own API ID and hash. Telegram sends a sign-in code; two-step password is supported. Session files stay on this PC.</p>
      {profiles.map((profile) => <div className="telegram-row" key={profile.name}><div><strong>{profile.name}</strong><small>{maskedPhone(profile.phone)} · {profile.authorized ? 'Session saved' : profile.pending ? 'Waiting for code' : 'Sign-in required'}</small></div><button disabled={!profile.authorized && !profile.pending} onClick={() => { if (profile.authorized) { setLiveProfile(profile.name); setTab('sources'); void loadChats(profile.name); } else { setAccountName(profile.name); setDelivery(profile.delivery ?? ''); setNextDelivery(profile.next_delivery ?? ''); setResendAfter(profile.resend_after ?? 0); setLoginStage('code'); } }}>{profile.authorized ? 'Use' : 'Continue'}</button>{!profile.authorized && <><button disabled={busy} onClick={() => void requestSavedCode(profile.name)}>Request new code</button><button disabled={busy} onClick={() => void startQr(profile.name)}>Use QR</button></>}</div>)}
      {qrStage === 'waiting' && qrImage && <div className="telegram-qr"><img src={qrImage} alt="Telegram sign-in QR code" /><small>On your phone: Telegram → Settings → Devices → Link Desktop Device. Scan this QR and approve the sign-in.</small></div>}
      {qrStage === 'expired' && <button onClick={() => void startQr(accountName)}>QR expired · generate a new one</button>}
      <label>Profile name<input value={accountName} onChange={(event) => setAccountName(event.target.value)} placeholder="my_account" /></label>
      {loginStage === 'details' && <><label>API ID<input type="number" value={apiId} onChange={(event) => setApiId(event.target.value)} /></label><label>API hash<input type="password" value={apiHash} onChange={(event) => setApiHash(event.target.value)} autoComplete="off" /></label><label>Phone with country code<input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+380..." /></label><button className="button button-primary" disabled={busy || !accountName || !apiId || !apiHash || !phone} onClick={() => void startLogin()}>{busy ? 'Connecting…' : 'Send Telegram code'}</button></>}
      {loginStage === 'code' && <><p className="telegram-muted">Code delivery: <strong>{delivery || 'Check the verified Telegram service chat in your other signed-in Telegram apps.'}</strong></p><label>Telegram code<input value={code} onChange={(event) => setCode(event.target.value)} autoComplete="one-time-code" /></label><button className="button button-primary" disabled={busy || !code} onClick={() => void finishLogin()}>{busy ? 'Checking…' : 'Sign in'}</button>{nextDelivery && <button disabled={busy || clock < resendAfter} onClick={() => void resendCode()}>Resend via {nextDelivery}{clock < resendAfter ? ` in ${resendAfter - clock}s` : ''}</button>}<button className="button button-quiet" onClick={() => setLoginStage('details')}>Edit account details</button></>}
      {loginStage === 'password' && <><label>Two-step password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></label><button className="button button-primary" disabled={busy || !password} onClick={() => void finishLogin()}>{busy ? 'Checking…' : 'Complete sign-in'}</button></>}
      <small>Requires Python 3 with Telethon installed: py -3 -m pip install telethon</small>
    </section>}
    {tab === 'sources' && <section><h3>Sources & output</h3><div className="telegram-tabs"><button className={mode === 'live' ? 'active' : ''} onClick={() => setMode('live')}>Connected account</button><button className={mode === 'export' ? 'active' : ''} onClick={() => setMode('export')}>JSON export</button></div>
      {mode === 'live' ? <><label>Account<select value={liveProfile} onChange={(event) => { setLiveProfile(event.target.value); setChats([]); setLiveMessages([]); }}><option value="">Choose account</option>{profiles.filter((item) => item.authorized).map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}</select></label><button disabled={busy || !liveProfile} onClick={() => void loadChats()}>{busy ? 'Loading…' : 'Load chats'}</button>{chats.length > 0 && <><label>Source chat<select value={liveChat} onChange={(event) => { setLiveChat(event.target.value); setLiveMessages([]); }}>{chats.map((item) => <option key={item.id} value={item.id}>{item.title} ({item.kind})</option>)}</select></label><button disabled={busy || !liveChat} onClick={() => void fetchMessages()}>{busy ? 'Loading…' : 'Read recent messages'}</button></>}</> : !archive ? <><p className="telegram-muted">Load a Telegram Desktop JSON export to choose a chat.</p><input type="file" accept=".json,application/json" onChange={(event) => void load(event.target.files?.[0])} /></> : <><div className="telegram-row"><div><strong>{archive.profile}</strong><small>Export profile · {archive.sources.length} chats</small></div><label className="telegram-replace">Replace export<input type="file" accept=".json,application/json" onChange={(event) => void load(event.target.files?.[0])} /></label></div><label>Source chat<select value={selected} onChange={(event) => setSelected(event.target.value)}>{archive.sources.map((item) => <option key={item.id} value={item.id}>{item.title} ({item.messages.length} text messages)</option>)}</select></label></>}
      {(mode === 'live' ? !!liveChat : !!source) && <><label>Text or author filter<input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Optional keyword" /></label><label>Recent messages<select value={limit} onChange={(event) => setLimit(Number(event.target.value))}><option value={50}>50</option><option value={200}>200</option><option value={500}>500</option></select></label><pre className="telegram-preview">{mode === 'live' ? formatTelegramOutput(liveFiltered, limit) || 'Click Read recent messages.' : filtered ? formatTelegramOutput(filtered, limit) || 'No matching messages.' : ''}</pre><div className="telegram-save"><input value={name} onChange={(event) => setName(event.target.value)} placeholder="Preset name" /><button disabled={!name.trim()} onClick={savePreset}>Save preset</button></div><div className="modal-actions"><button className="button button-primary" disabled={mode === 'live' ? !liveFiltered.messages.length : !filtered?.messages.length} onClick={createOutput}>Create output clue</button></div></>}
    </section>}
  </div></Modal>;
}
