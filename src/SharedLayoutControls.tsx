import { useCallback, useEffect, useRef, useState } from 'react';
import { Cloud, CloudOff, CloudUpload, Download, RefreshCw, X } from 'lucide-react';
import { layoutKey, parseSharedLayout, parseSnapshot, SHARED_BACKUP_KEY, SHARED_BASE_KEY, type SharedLayout, type SharedSnapshot } from './sharedLayout';

type Props = { layout: SharedLayout; busy: boolean; open: boolean; onOpen: (open: boolean) => void; onLoad: (layout: SharedLayout) => void; onNotify: (message: string) => void };
function cachedBase(): SharedSnapshot | null {
  try { return parseSnapshot(JSON.parse(localStorage.getItem(SHARED_BASE_KEY) ?? 'null')); } catch { return null; }
}
function cachedBackup(): SharedLayout | null {
  try { return parseSharedLayout(JSON.parse(localStorage.getItem(SHARED_BACKUP_KEY) ?? 'null')); } catch { return null; }
}

export default function SharedLayoutControls({ layout, busy, open, onOpen, onLoad, onNotify }: Props) {
  const key = layoutKey(layout);
  const current = useRef({ layout, key, busy, onLoad });current.current = { layout, key, busy, onLoad };
  const initialKey = useRef(key);
  const [base, setBase] = useState(cachedBase);
  const baseRef = useRef(base);
  const [remote, setRemote] = useState<SharedSnapshot | null>(null);
  const remoteRef = useRef(remote);
  const [backup, setBackup] = useState(cachedBackup);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'offline' | 'unconfigured'>('loading');
  const phaseRef = useRef(phase);phaseRef.current = phase;
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState('');
  const [notice, setNotice] = useState('');
  const loaded = useRef(false), mounted = useRef(false);
  const request = useRef<AbortController | null>(null);
  const dirty = !!base && (!base.layout || layoutKey(base.layout) !== key);
  const conflict = !!remote?.layout && (!base || remote.revision !== base.revision);

  const remember = useCallback((snapshot: SharedSnapshot) => {
    baseRef.current = snapshot;setBase(snapshot);
    try { localStorage.setItem(SHARED_BASE_KEY, JSON.stringify(snapshot)); } catch { /* The current layout is still kept in memory. */ }
  }, []);
  const acceptRemote = useCallback((snapshot: SharedSnapshot) => {
    remember(snapshot);
    if (snapshot.layout && layoutKey(snapshot.layout) !== current.current.key) current.current.onLoad(snapshot.layout);
  }, [remember]);

  const refresh = useCallback(async (): Promise<SharedSnapshot | null> => {
    if (request.current) return null;
    const controller = new AbortController();request.current = controller;setReading(true);
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch('/api/layout', { cache: 'no-store', signal: controller.signal });
      if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('공용 저장 API를 확인하지 못했습니다. 최신 배포를 확인해 주세요.');
      const value = await response.json();
      if (request.current !== controller || !mounted.current) return null;
      if (!response.ok) {
        setPhase(value.code === 'DATABASE_NOT_CONFIGURED' ? 'unconfigured' : 'offline');
        setProblem(value.error || '공용 배치를 불러오지 못했습니다.');return null;
      }
      const snapshot = parseSnapshot(value), local = current.current, previous = baseRef.current;
      remoteRef.current = snapshot;setRemote(snapshot);setPhase('ready');setProblem('');
      if (!snapshot.layout) {
        // A new DB stays empty until somebody explicitly publishes a layout.
        remember(snapshot);
      } else if (layoutKey(snapshot.layout) === local.key) {
        remember(snapshot);
      } else {
        const clean = previous?.layout && layoutKey(previous.layout) === local.key;
        const emptyFirstVisit = !loaded.current && !previous && local.layout.assets.length === 0 && local.key === initialKey.current;
        if (!local.busy && (clean || emptyFirstVisit)) acceptRemote(snapshot);
        // Otherwise keep the local draft and surface the newer revision. Neither
        // polling nor opening this dialog silently discards an in-progress edit.
      }
      loaded.current = true;
      return snapshot;
    } catch {
      if (request.current === controller && mounted.current) {
        setPhase('offline');setProblem('공용 배치를 불러오지 못했습니다. 브라우저의 배치는 유지됩니다. 연결을 다시 확인해 주세요.');
      }
      return null;
    } finally {
      clearTimeout(timeout);
      if (request.current === controller) { request.current = null;if (mounted.current) setReading(false); }
    }
  }, [acceptRemote, remember]);

  useEffect(() => {
    mounted.current = true;void refresh();
    const poll = () => { if (!document.hidden && phaseRef.current !== 'unconfigured') void refresh(); };
    const timer = setInterval(poll, 5000);
    window.addEventListener('focus', poll);window.addEventListener('online', poll);
    document.addEventListener('visibilitychange', poll);
    return () => {
      mounted.current = false;request.current?.abort();request.current = null;clearInterval(timer);
      window.removeEventListener('focus', poll);window.removeEventListener('online', poll);document.removeEventListener('visibilitychange', poll);
    };
  }, [refresh]);

  const save = async () => {
    const previous = baseRef.current, latest = remoteRef.current;
    if (request.current || phase !== 'ready' || !previous || current.current.busy || latest?.revision !== previous.revision) return;
    let sent: SharedLayout;
    try { sent = parseSharedLayout(current.current.layout); } catch (error) { setProblem(error instanceof Error ? error.message : '배치를 확인해 주세요.');onOpen(true);return; }
    const controller = new AbortController();request.current = controller;setSaving(true);setProblem('');setNotice('');
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch('/api/layout', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: previous.revision, layout: sent }), signal: controller.signal,
      });
      const value = await response.json();
      if (request.current !== controller || !mounted.current) return;
      if (response.status === 409) {
        const snapshot = parseSnapshot(value.current);remoteRef.current = snapshot;setRemote(snapshot);
        setProblem('다른 사람이 먼저 저장했습니다. 내 배치를 백업한 뒤 최신 공용 배치를 불러와 주세요.');onOpen(true);return;
      }
      if (!response.ok) throw new Error(value.error || '공용 배치를 저장하지 못했습니다.');
      const snapshot = parseSnapshot(value);remember(snapshot);remoteRef.current = snapshot;setRemote(snapshot);
      setNotice('공용 배치를 저장했습니다. 다른 접속자에게도 반영됩니다.');
      onNotify('공용 배치를 저장했습니다.');
    } catch {
      if (request.current === controller && mounted.current) {
        setPhase('offline');setProblem('공용 저장을 확인하지 못했습니다. 내 배치는 유지됩니다. 연결 확인 후 다시 시도해 주세요.');onOpen(true);
      }
    } finally {
      clearTimeout(timeout);
      if (request.current === controller) { request.current = null;if (mounted.current) setSaving(false); }
    }
  };

  const loadLatest = async () => {
    if (current.current.busy) return;
    const snapshot = await refresh();if (!snapshot?.layout) return;
    if (layoutKey(snapshot.layout) !== current.current.key) {
      // An explicit replacement saves a recoverable JSON first. If storage is
      // unavailable, do not destroy the only copy of this browser's draft.
      try {
        const saved = parseSharedLayout(current.current.layout);
        localStorage.setItem(SHARED_BACKUP_KEY, JSON.stringify(saved));setBackup(saved);
      } catch { setProblem('내 배치를 백업하지 못했습니다. 먼저 JSON으로 내려받아 보관해 주세요.');return; }
    }
    acceptRemote(snapshot);setProblem('');setNotice('최신 공용 배치를 불러왔습니다.');
    onNotify('최신 공용 배치를 불러왔습니다.');
  };
  const downloadBackup = () => {
    if (!backup) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');a.href = url;a.download = 'labspace-before-shared-load.json';a.click();setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const status = saving ? '공용 저장 중' : phase === 'loading' ? '공용 배치 연결 중'
    : phase === 'unconfigured' ? '브라우저 저장 · DB 미연결' : phase === 'offline' ? '공용 연결 확인 필요'
    : conflict ? '새 공용 배치 있음' : remote?.revision === 0 ? '첫 공용 저장 필요' : dirty ? '공용 저장 전 변경 있음' : '공용 배치 최신';
  const canSave = phase === 'ready' && !!base && !conflict && dirty && !busy && !saving && !reading;
  return <>
    <button className="button quiet shared-save" aria-label="공용 배치 저장" title={busy ? '배치 또는 속성 수정을 먼저 완료해 주세요.' : status} disabled={!canSave} onClick={() => void save()}><CloudUpload size={15}/><span>{saving ? '저장 중' : '공용 저장'}</span></button>
    <button className={`icon-button shared-status ${conflict || problem ? 'needs-attention' : ''}`} aria-label="공용 배치 관리" title={status} onClick={() => onOpen(true)}>{phase === 'offline' || phase === 'unconfigured' ? <CloudOff size={16}/> : <Cloud size={16}/>}{(dirty || conflict) && <i/>}</button>
    {open && <div className="modal-backdrop" onClick={() => onOpen(false)}><section className="modal shared-modal" role="dialog" aria-modal="true" aria-labelledby="shared-title" onClick={e => e.stopPropagation()}>
      <div className="modal-heading"><h2 id="shared-title">공용 배치</h2><button className="icon-button" aria-label="공용 배치 닫기" autoFocus onClick={() => onOpen(false)}><X size={19}/></button></div>
      <div className="shared-content">
        <p className="shared-state" role="status">{status}</p>
        <p>장비 배치와 방 조명·칸 크기를 함께 저장합니다. 시점·이동 속도·화면 표시 설정은 각자 유지합니다.</p>
        {remote?.layout && <p className="shared-details">공용 장비 {remote.layout.assets.length}개 · 버전 {remote.revision}<br/>마지막 저장 {new Date(remote.updatedAt!).toLocaleString('ko-KR')}</p>}
        {phase === 'ready' && remote?.revision === 0 && <p>아직 공용 배치가 없습니다. 현재 배치를 공용 저장하면 모두 같은 배치로 시작합니다.</p>}
        {conflict && <p className="shared-warning">다른 공용 배치가 있습니다. 현재 화면은 그대로 유지했습니다. 최신 배치를 불러오면 내 배치를 먼저 자동 백업합니다.</p>}
        {dirty && !conflict && <p>이 브라우저에만 저장된 변경 사항이 있습니다. 공용 저장을 눌러 공유하세요.</p>}
        {busy && <p>배치 중인 블록이나 속성 수정을 완료하거나 취소한 뒤 공용 저장해 주세요.</p>}
        {problem && <p className="form-error" role="alert">{problem}</p>}
        {notice && <p className="shared-notice" role="status">{notice}</p>}
        <div className="shared-actions">
          <button className="button primary" disabled={!canSave} onClick={() => void save()}><CloudUpload size={15}/>현재 배치 공용 저장</button>
          <button className="button secondary" disabled={busy || reading || saving || !remote?.layout} onClick={() => void loadLatest()}><Download size={15}/>최신 공용 배치 불러오기</button>
          <button className="button secondary" disabled={reading || saving} onClick={() => void refresh()}><RefreshCw size={15}/>연결 확인</button>
          {backup && <button className="button secondary" onClick={downloadBackup}><Download size={15}/>내 배치 백업 내려받기</button>}
        </div>
        <p className="shared-note">편집하지 않을 때 다른 사람의 저장 내용을 약 5초마다 확인합니다. 같은 버전을 동시에 수정하면 먼저 저장한 배치를 보호합니다.</p>
      </div>
    </section></div>}
  </>;
}
