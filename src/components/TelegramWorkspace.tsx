import { useEffect, useRef, useState } from 'react';
import { formatTelegramOutput, parseTelegramExport, type TelegramExport } from '../lib/telegramExport';
import { telegramRequest, type TelegramChat, type TelegramChatCursor, type TelegramProfile } from '../lib/telegramClient';
import { Modal } from './Modal';
import type { ThoughtNode } from '../types';

interface Preset { id: string; name: string; profile: string; sourceId: string; sourceTitle: string; filter: string; search?: string; limit: number; mode?: 'live' | 'export' }
const presetKey = 'unfold:telegram-presets:v1';
function readPresets(): Preset[] {
  try { const value: unknown = JSON.parse(localStorage.getItem(presetKey) ?? '[]'); return Array.isArray(value) ? value.filter((item): item is Preset => typeof item?.id === 'string' && typeof item?.name === 'string') : []; }
  catch { return []; }
}
const maskedPhone = (phone: string) => phone.length > 4 ? `${'*'.repeat(Math.max(0, phone.length - 4))}${phone.slice(-4)}` : phone;

export function TelegramWorkspace({ onClose, onCreate }: { onClose: () => void; onCreate: (title: string, output: NonNullable<ThoughtNode['telegramOutput']>) => void }) {
  const [tab, setTab] = useState<'presets' | 'accounts' | 'sources'>('presets');
  const [presets, setPresets] = useState(readPresets);
  const [archive, setArchive] = useState<TelegramExport | null>(null);
  const [selected, setSelected] = useState('');
  const [filter, setFilter] = useState('');
  const [limit, setLimit] = useState(200);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [workerStatus, setWorkerStatus] = useState('Checking Telegram worker…');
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
  const [chatCursor, setChatCursor] = useState<TelegramChatCursor | null>(null);
  const [hasMoreChats, setHasMoreChats] = useState(false);
  const [loadingAllChats, setLoadingAllChats] = useState(false);
  const stopLoadingChats = useRef(false);
  const [chatQuery, setChatQuery] = useState('');
  const [publicTarget, setPublicTarget] = useState('');
  const [liveChat, setLiveChat] = useState('');
  const [liveMessages, setLiveMessages] = useState<import('../lib/telegramExport').TelegramMessage[]>([]);
  const [messageCursor, setMessageCursor] = useState<number | null>(null);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [serverSearch, setServerSearch] = useState('');
  const [mode, setMode] = useState<'live' | 'export'>('live');
  const [pendingPreset, setPendingPreset] = useState<Preset | null>(null);
  const source = archive?.sources.find((item) => item.id === selected);
  const filtered = source ? { ...source, messages: source.messages.filter((item) => `${item.author} ${item.text}`.toLocaleLowerCase().includes(filter.toLocaleLowerCase().trim())) } : null;
  const liveSource = chats.find((item) => item.id === liveChat);
  const liveFiltered = { id: liveChat, title: liveSource?.title ?? 'Telegram chat', type: liveSource?.kind ?? 'chat', messages: liveMessages.filter((item) => `${item.author} ${item.text}`.toLocaleLowerCase().includes(filter.toLocaleLowerCase().trim())) };
  const visibleChats = chats.filter((item) => `${item.title} ${item.username ?? ''}`.toLocaleLowerCase().includes(chatQuery.toLocaleLowerCase().trim()));
  useEffect(() => { const timer = window.setInterval(() => setClock(Math.floor(Date.now() / 1000)), 1000); return () => window.clearInterval(timer); }, []);
  useEffect(() => {
    void telegramRequest({ action: 'diagnostics' }).then((reply) => setWorkerStatus(`Telegram worker: ${reply.worker === 'bundled' ? 'included with Unfold' : 'local Python'} · Telethon ${reply.telethonVersion ?? 'available'}`)).catch(() => setWorkerStatus('Telegram worker unavailable · install Python 3 and Telethon or use a bundled installer'));
    if (qrStage !== 'waiting' || !accountName) return;
    const timer = window.setInterval(() => { void telegramRequest({ action: 'qr_status', name: accountName }).then(async (reply) => {
      if (reply.stage === 'ready') { setQrStage('idle'); setQrImage(''); setLoginStage('details'); const fresh = await telegramRequest({ action: 'profiles' }); setProfiles(fresh.profiles ?? []); setLiveProfile(accountName); }
      if (reply.stage === 'password') { setQrStage('password'); setLoginStage('password'); }
      if (reply.stage === 'expired' || reply.stage === 'error') { setQrStage('expired'); setQrImage(''); if (reply.error) setError(reply.error); }
    }).catch((cause) => setError(cause instanceof Error ? cause.message : 'QR status unavailable')); }, 2000);
    return () => window.clearInterval(timer);
  }, [qrStage, accountName]);

  useEffect(() => {
    void telegramRequest({ action: 'profiles' }).then((reply) => { setProfiles(reply.profiles ?? []); setLiveProfile(reply.profiles?.find((item) => item.authorized)?.name ?? ''); }).catch((cause) => setError(cause instanceof Error ? cause.message : 'Telegram unavailable'));
    void telegramRequest({ action: 'presets' }).then(async (reply) => {
      const saved = (reply.presets ?? []) as Preset[];
      if (saved.length) { setPresets(saved); localStorage.removeItem(presetKey); }
      else { const old = readPresets(); if (old.length) { await telegramRequest({ action: 'save_presets', presets: old }); localStorage.removeItem(presetKey); } }
    }).catch(() => { /* Keep legacy local presets if the local bridge is unavailable. */ });
  }, []);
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
  const useProfile = async (profileName: string) => {
    const reply = await run({ action: 'verify', name: profileName });
    if (reply?.profiles) setProfiles(reply.profiles);
    if (!reply?.authorized) { setAccountName(profileName); setTab('accounts'); setError('Telegram session needs sign-in again. Request a new code or use QR.'); return; }
    setLiveProfile(profileName); setTab('sources');
    void loadChats(profileName);
  };
  const removeProfile = async (profileName: string) => {
    if (!window.confirm(`Remove ${profileName} and its Telegram session from this PC?`)) return;
    const reply = await run({ action: 'remove_profile', name: profileName });
    if (reply?.profiles) { setProfiles(reply.profiles); if (liveProfile === profileName) { setLiveProfile(''); setChats([]); setLiveChat(''); setLiveMessages([]); } }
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
  const loadChats = async (profile = liveProfile, more = false) => {
    const reply = await run({ action: 'chats', name: profile, limit: 50, cursor: more ? chatCursor : null });
    if (reply?.chats) {
      setChats((current) => more ? [...current, ...reply.chats!.filter((item) => !current.some((saved) => saved.id === item.id))] : reply.chats!);
      if (!more) { setLiveChat(reply.chats[0]?.id ?? ''); setLiveMessages([]); }
      setChatCursor(reply.nextCursor && typeof reply.nextCursor === 'object' ? reply.nextCursor : null);
      setHasMoreChats(!!reply.hasMore); setMode('live');
    }
  };
  const loadAllChats = async () => {
    if (!chatCursor || !liveProfile) return;
    stopLoadingChats.current = false;
    setLoadingAllChats(true); setBusy(true); setError('');
    let cursor: TelegramChatCursor | null = chatCursor;
    try {
      for (let page = 0; page < 200 && cursor && !stopLoadingChats.current; page += 1) {
        const reply = await telegramRequest({ action: 'chats', name: liveProfile, limit: 50, cursor });
        const batch = reply.chats ?? [];
        setChats((current) => [...current, ...batch.filter((item) => !current.some((saved) => saved.id === item.id))]);
        cursor = reply.nextCursor && typeof reply.nextCursor === 'object' ? reply.nextCursor : null;
        setChatCursor(cursor); setHasMoreChats(!!reply.hasMore);
        if (!reply.hasMore) break;
      }
      if (cursor && !stopLoadingChats.current) setError('Stopped after 10,000 chats. Narrow the account or continue loading pages.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not finish loading chats'); }
    finally { setBusy(false); setLoadingAllChats(false); }
  };
  const resolveChat = async () => {
    const reply = await run({ action: 'resolve_chat', name: liveProfile, target: publicTarget });
    if (reply?.chat) { const found = reply.chat; setChats((current) => current.some((item) => item.id === found.id) ? current : [found, ...current]); setLiveChat(found.id); setLiveMessages([]); setPublicTarget(''); }
  };
  const fetchMessages = async (more = false) => {
    const reply = await run({ action: 'messages', name: liveProfile, chatId: liveChat, limit: Math.min(200, limit), beforeId: more ? messageCursor : null, search: serverSearch });
    if (reply?.messages) {
      setLiveMessages((current) => more ? [...reply.messages!.filter((item) => !current.some((saved) => saved.id === item.id)), ...current] : reply.messages!);
      setMessageCursor(typeof reply.nextCursor === 'number' ? reply.nextCursor : null);
      setHasMoreMessages(!!reply.hasMore);
    }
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
    const next = [...presets, { id: crypto.randomUUID(), name: name.trim(), profile: mode === 'live' ? liveProfile : archive!.profile, sourceId: mode === 'live' ? liveChat : source!.id, sourceTitle: mode === 'live' ? liveSource!.title : source!.title, filter, search: mode === 'live' ? serverSearch : '', limit, mode }];
    void telegramRequest({ action: 'save_presets', presets: next }).then(() => { setPresets(next); localStorage.removeItem(presetKey); setName(''); setTab('presets'); }).catch((cause) => setError(cause instanceof Error ? cause.message : 'Could not save preset'));
  };
  const applyPreset = (preset: Preset) => {
    setFilter(preset.filter); setServerSearch(preset.search ?? ''); setLimit(preset.limit); setTab('sources');
    if (preset.mode === 'live') {
      setMode('live'); setLiveProfile(preset.profile); setLiveChat(preset.sourceId); setLiveMessages([]);
      void loadChats(preset.profile).then(() => {
        setChats((current) => current.some((item) => item.id === preset.sourceId) ? current : [{ id: preset.sourceId, title: preset.sourceTitle, kind: 'saved' }, ...current]);
        setLiveChat(preset.sourceId);
      });
      return;
    }
    setMode('export');
    const found = archive?.sources.find((item) => item.id === preset.sourceId && item.title === preset.sourceTitle);
    if (found) { setSelected(found.id); setError(''); }
    else { setPendingPreset(preset); setError('Load a fresh JSON export containing this source to use the preset.'); }
  };
  const removePreset = (id: string) => {
    const next = presets.filter((item) => item.id !== id);
    void telegramRequest({ action: 'save_presets', presets: next }).then(() => setPresets(next)).catch((cause) => setError(cause instanceof Error ? cause.message : 'Could not remove preset'));
  };
  const createOutput = () => {
    const target = mode === 'live' ? liveFiltered : filtered;
    if (!target?.messages.length) return;
    const output = formatTelegramOutput(target, limit);
    onCreate(`Telegram · ${target.title}`, { mode, profile: mode === 'live' ? liveProfile : archive?.profile ?? 'Telegram export', sourceId: target.id, sourceTitle: target.title, search: mode === 'live' ? serverSearch : '', filter, limit, snapshot: output, messageCount: Math.min(limit, target.messages.length), fetchedAt: new Date().toISOString(), lastSeenId: mode === 'live' ? Math.max(0, ...liveMessages.map((item) => item.id)) : undefined });
    onClose();
  };

  return <Modal title="Telegram parser" onClose={onClose} wide><div className="telegram-workspace">
    <nav className="telegram-tabs"><button className={tab === 'presets' ? 'active' : ''} onClick={() => setTab('presets')}>Presets</button><button className={tab === 'accounts' ? 'active' : ''} onClick={() => setTab('accounts')}>Accounts</button><button className={tab === 'sources' ? 'active' : ''} onClick={() => setTab('sources')}>Sources & output</button></nav>
    {error && <p className="telegram-error" role="alert">{error}</p>}
    {tab === 'presets' && <section><h3>Saved parser setups</h3><p className="telegram-muted">A preset remembers the profile name, source, text filter and output size. Load a current JSON export before running it.</p>{presets.length ? presets.map((preset) => <div className="telegram-row" key={preset.id}><div><strong>{preset.name}</strong><small>{preset.profile} · {preset.sourceTitle} · {preset.filter || 'No filter'}</small></div><button onClick={() => applyPreset(preset)}>Use</button><button aria-label={`Delete ${preset.name}`} onClick={() => removePreset(preset.id)}>Delete</button></div>) : <p className="telegram-muted">No presets yet. Import a source and save your first setup.</p>}</section>}
    {tab === 'accounts' && <section><h3>Accounts</h3><p className="telegram-muted">Add a Telegram account with your own API ID and hash. Telegram sends a sign-in code; two-step password is supported. Session files stay on this PC.</p>
      {profiles.map((profile) => <div className="telegram-row" key={profile.name}><div><strong>{profile.name}</strong><small>{maskedPhone(profile.phone)} · {profile.authorized ? 'Saved login · verify on use' : profile.pending ? 'Waiting for code' : 'Sign-in required'}</small></div><button disabled={busy || (!profile.authorized && !profile.pending)} onClick={() => { if (profile.authorized) { void useProfile(profile.name); } else { setAccountName(profile.name); setDelivery(profile.delivery ?? ''); setNextDelivery(profile.next_delivery ?? ''); setResendAfter(profile.resend_after ?? 0); setLoginStage('code'); } }}>{profile.authorized ? 'Use' : 'Continue'}</button>{!profile.authorized && <><button disabled={busy} onClick={() => void requestSavedCode(profile.name)}>Request new code</button><button disabled={busy} onClick={() => void startQr(profile.name)}>Use QR</button></>}<button disabled={busy} onClick={() => void removeProfile(profile.name)} aria-label={`Remove ${profile.name}`}>Remove</button></div>)}
      {qrStage === 'waiting' && qrImage && <div className="telegram-qr"><img src={qrImage} alt="Telegram sign-in QR code" /><small>On your phone: Telegram → Settings → Devices → Link Desktop Device. Scan this QR and approve the sign-in.</small></div>}
      {qrStage === 'expired' && <button onClick={() => void startQr(accountName)}>QR expired · generate a new one</button>}
      <label>Profile name<input value={accountName} onChange={(event) => setAccountName(event.target.value)} placeholder="my_account" /></label>
      {loginStage === 'details' && <><label>API ID<input type="number" value={apiId} onChange={(event) => setApiId(event.target.value)} /></label><label>API hash<input type="password" value={apiHash} onChange={(event) => setApiHash(event.target.value)} autoComplete="off" /></label><label>Phone with country code<input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+380..." /></label><button className="button button-primary" disabled={busy || !accountName || !apiId || !apiHash || !phone} onClick={() => void startLogin()}>{busy ? 'Connecting…' : 'Send Telegram code'}</button></>}
      {loginStage === 'code' && <><p className="telegram-muted">Code delivery: <strong>{delivery || 'Check the verified Telegram service chat in your other signed-in Telegram apps.'}</strong></p><label>Telegram code<input value={code} onChange={(event) => setCode(event.target.value)} autoComplete="one-time-code" /></label><button className="button button-primary" disabled={busy || !code} onClick={() => void finishLogin()}>{busy ? 'Checking…' : 'Sign in'}</button>{nextDelivery && <button disabled={busy || clock < resendAfter} onClick={() => void resendCode()}>Resend via {nextDelivery}{clock < resendAfter ? ` in ${resendAfter - clock}s` : ''}</button>}<button className="button button-quiet" onClick={() => setLoginStage('details')}>Edit account details</button></>}
      {loginStage === 'password' && <><label>Two-step password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></label><button className="button button-primary" disabled={busy || !password} onClick={() => void finishLogin()}>{busy ? 'Checking…' : 'Complete sign-in'}</button></>}
      <small>{workerStatus}</small>
    </section>}
    {tab === 'sources' && <section><h3>Sources & output</h3><div className="telegram-tabs"><button className={mode === 'live' ? 'active' : ''} onClick={() => setMode('live')}>Connected account</button><button className={mode === 'export' ? 'active' : ''} onClick={() => setMode('export')}>JSON export</button></div>
      {mode === 'live' ? <>
        <label>Account<select value={liveProfile} onChange={(event) => { setLiveProfile(event.target.value); setChats([]); setLiveChat(''); setChatCursor(null); setHasMoreChats(false); setLiveMessages([]); }}><option value="">Choose account</option>{profiles.filter((item) => item.authorized).map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}</select></label>
        <button disabled={busy || !liveProfile} onClick={() => void loadChats()}>{busy ? 'Loading…' : 'Load my chats'}</button>
        {chats.length > 0 && <>
          <label>Search loaded chats<input value={chatQuery} onChange={(event) => setChatQuery(event.target.value)} placeholder="Name or @username" /></label>
          <small>{visibleChats.length} matching · {chats.length} loaded{hasMoreChats ? ' · more available' : ''}</small>
          <label>Source chat<select size={Math.min(7, Math.max(2, visibleChats.length))} value={liveChat} onChange={(event) => { setLiveChat(event.target.value); setLiveMessages([]); setMessageCursor(null); setHasMoreMessages(false); }}>{visibleChats.map((item) => <option key={item.id} value={item.id}>{item.title} ({item.kind})</option>)}</select></label>
          {hasMoreChats && <div className="telegram-save"><button disabled={busy} onClick={() => void loadChats(liveProfile, true)}>Load more</button>{loadingAllChats ? <button onClick={() => { stopLoadingChats.current = true; }}>Stop search</button> : <button disabled={busy} onClick={() => void loadAllChats()}>Search all my chats</button>}</div>}
          <small>Search covers loaded chats. Search all my chats loads the remaining dialogs with progress.</small>
        </>}
        <div className="telegram-save"><input value={publicTarget} onChange={(event) => setPublicTarget(event.target.value)} placeholder="Public @username or t.me link" /><button disabled={busy || !liveProfile || !publicTarget.trim()} onClick={() => void resolveChat()}>Open source</button></div>
      </> : !archive ? <><p className="telegram-muted">Load a Telegram Desktop JSON export to choose a chat.</p><input type="file" accept=".json,application/json" onChange={(event) => void load(event.target.files?.[0])} /></> : <><div className="telegram-row"><div><strong>{archive.profile}</strong><small>Export profile · {archive.sources.length} chats</small></div><label className="telegram-replace">Replace export<input type="file" accept=".json,application/json" onChange={(event) => void load(event.target.files?.[0])} /></label></div><label>Source chat<select value={selected} onChange={(event) => setSelected(event.target.value)}>{archive.sources.map((item) => <option key={item.id} value={item.id}>{item.title} ({item.messages.length} text messages)</option>)}</select></label></>}
      {(mode === 'live' ? !!liveChat : !!source) && <>
        {mode === 'live' && <><label>Search whole selected chat<input value={serverSearch} onChange={(event) => { setServerSearch(event.target.value); setLiveMessages([]); setMessageCursor(null); setHasMoreMessages(false); }} placeholder="Optional Telegram search query" /></label><button disabled={busy || !liveChat} onClick={() => void fetchMessages(false)}>{busy ? 'Loading…' : serverSearch ? 'Search messages' : 'Read recent messages'}</button>{hasMoreMessages && <button disabled={busy} onClick={() => void fetchMessages(true)}>Load older messages</button>}<small>{liveMessages.length} messages loaded{hasMoreMessages ? ' · older available' : ''}</small></>}
        <label>Filter loaded text or author<input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Optional local keyword" /></label>
        <label>Page / output limit<select value={limit} onChange={(event) => setLimit(Number(event.target.value))}><option value={50}>50</option><option value={100}>100</option><option value={200}>200</option></select></label>
        <pre className="telegram-preview">{mode === 'live' ? formatTelegramOutput(liveFiltered, liveFiltered.messages.length) || 'Read messages to preview them.' : filtered ? formatTelegramOutput(filtered, limit) || 'No matching messages.' : ''}</pre>
        <div className="telegram-save"><input value={name} onChange={(event) => setName(event.target.value)} placeholder="Preset name" /><button disabled={!name.trim()} onClick={savePreset}>Save preset</button></div>
        <div className="modal-actions"><button className="button button-primary" disabled={mode === 'live' ? !liveFiltered.messages.length : !filtered?.messages.length} onClick={createOutput}>Create output clue</button></div>
      </>}
    </section>}
  </div></Modal>;
}
