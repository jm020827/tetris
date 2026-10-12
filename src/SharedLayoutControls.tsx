import { useCallback, useEffect, useRef, useState } from 'react';
import { Cloud, CloudOff, CloudUpload, Download, RefreshCw, X } from 'lucide-react';
import { layoutKey, parseSharedLayout, parseSnapshot, SHARED_BACKUP_KEY, SHARED_BASE_KEY, type SharedLayout, type SharedSnapshot } from './sharedLayout';
import { readSharedBackups, storeSharedBackup, type SharedBackup } from './sharedBackups';

type Props = { layout: SharedLayout; hasSavedLayout: boolean; busy: boolean; open: boolean; onOpen: (open: boolean) => void; onLoad: (layout: SharedLayout) => void; onNotify: (message: string) => void };
type SaveReview = { local: SharedLayout; key: string; remote: SharedSnapshot };
function cachedBase(): SharedSnapshot | null {
  try { return parseSnapshot(JSON.parse(localStorage.getItem(SHARED_BASE_KEY) ?? 'null')); } catch { return null; }
}
function cachedBackup(): SharedLayout | null {
  try { return parseSharedLayout(JSON.parse(localStorage.getItem(SHARED_BACKUP_KEY) ?? 'null')); } catch { return null; }
}
function downloadLayout(layout: SharedLayout, filename: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(layout, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');a.href = url;a.download = filename;a.click();setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function SharedLayoutControls({ layout, hasSavedLayout, busy, open, onOpen, onLoad, onNotify }: Props) {
  const key = layoutKey(layout);
  const current = useRef({ layout, key, busy, open, onLoad });current.current = { layout, key, busy, open, onLoad };
  const initialKey = useRef(key);
  const [base, setBase] = useState(cachedBase);
  const baseRef = useRef(base);
  const [remote, setRemote] = useState<SharedSnapshot | null>(null);
  const remoteRef = useRef(remote);
  const [legacyBackup] = useState(cachedBackup);
  const [backups, setBackups] = useState(readSharedBackups);
  const [review, setReview] = useState<SaveReview | null>(null);
  const reviewRef = useRef(review);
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

  const updateReview = useCallback((value: SaveReview | null) => { reviewRef.current = value;setReview(value); }, []);
  useEffect(() => { if (!open) updateReview(null); }, [open, updateReview]);
  const remember = useCallback((snapshot: SharedSnapshot) => {
    baseRef.current = snapshot;setBase(snapshot);
    try { localStorage.setItem(SHARED_BASE_KEY, JSON.stringify(snapshot)); } catch { /* The current layout is still kept in memory. */ }
  }, []);
  const archive = useCallback((local: SharedLayout, snapshot: SharedSnapshot, reason: SharedBackup['reason']) => {
    try {
      const saved = storeSharedBackup(local, snapshot, reason);
      setBackups(previous => [saved, ...previous]);return true;
    } catch {
      setProblem('브라우저에 백업을 저장하지 못해 작업을 중단했습니다. 현재 배치 JSON을 내려받아 보관하고 브라우저 저장 공간을 확인해 주세요.');return false;
    }
  }, []);
  const acceptRemote = useCallback((snapshot: SharedSnapshot, reason: 'load' | 'sync', preserve = true) => {
    if (snapshot.layout && layoutKey(snapshot.layout) !== current.current.key) {
      if (preserve && !archive(current.current.layout, snapshot, reason)) return false;
      current.current.onLoad(snapshot.layout);
    }
    remember(snapshot);return true;
  }, [archive, remember]);

  const refresh = useCallback(async (preserveLocal = false): Promise<SharedSnapshot | null> => {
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
      const received = parseSnapshot(value), local = current.current, previous = baseRef.current;
      // A delayed GET must not undo a newer revision already seen in a PUT/409.
      const snapshot = remoteRef.current && remoteRef.current.revision > received.revision ? remoteRef.current : received;
      remoteRef.current = snapshot;setRemote(snapshot);setPhase('ready');setProblem('');
      if (!preserveLocal && !reviewRef.current) {
        if (!snapshot.layout || layoutKey(snapshot.layout) === local.key) {
          // A new DB stays empty until somebody explicitly publishes a layout.
          remember(snapshot);
        } else if (!local.open) {
          const clean = previous?.layout && layoutKey(previous.layout) === local.key;
          const emptyFirstVisit = !hasSavedLayout && !loaded.current && !previous && local.layout.assets.length === 0 && local.key === initialKey.current;
          if (!local.busy && (clean || emptyFirstVisit)) acceptRemote(snapshot, 'sync', !emptyFirstVisit);
          // Local drafts (including a deliberately empty layout) remain intact.
        }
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
  }, [acceptRemote, hasSavedLayout, remember]);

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

  const publish = async (sent: SharedLayout, expected: SharedSnapshot) => {
    if (request.current || phase !== 'ready' || current.current.busy) return;
    if (remoteRef.current?.revision !== expected.revision) {
      setProblem('공용 배치가 다시 바뀌었습니다. 저장할 버전을 다시 확인해 주세요.');return;
    }
    setProblem('');setNotice('');
    // Preserve both sides before PUT. A storage failure prevents the write;
    // failed/conflicting requests still leave these immutable backups available.
    if (!archive(sent, expected, 'publish')) { onOpen(true);return; }
    const controller = new AbortController();request.current = controller;setSaving(true);
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch('/api/layout', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision: expected.revision, layout: sent }), signal: controller.signal,
      });
      const value = await response.json();
      if (request.current !== controller || !mounted.current) return;
      if (response.status === 409) {
        const snapshot = parseSnapshot(value.current);remoteRef.current = snapshot;setRemote(snapshot);updateReview(null);
        setProblem('다른 사람이 먼저 저장했습니다. 현재 배치는 그대로입니다. 현재 배치 공용 저장을 다시 눌러 바뀐 버전을 확인하거나 공용 배치를 불러오세요.');onOpen(true);return;
      }
      if (!response.ok) throw new Error(value.error || '공용 배치를 저장하지 못했습니다.');
      const snapshot = parseSnapshot(value);remember(snapshot);remoteRef.current = snapshot;setRemote(snapshot);updateReview(null);
      // Do not load the response: edits made while PUT was pending stay local.
      setNotice('현재 배치를 공용 저장했습니다. 교체 전 배치는 백업 기록에 보관했습니다.');
      onNotify('공용 배치를 저장했습니다.');
    } catch {
      if (request.current === controller && mounted.current) {
        setPhase('offline');setProblem('공용 저장을 확인하지 못했습니다. 내 배치와 백업은 유지됩니다. 연결 확인 후 다시 시도해 주세요.');onOpen(true);
      }
    } finally {
      clearTimeout(timeout);
      if (request.current === controller) { request.current = null;if (mounted.current) setSaving(false); }
    }
  };

  const prepareReplacement = async () => {
    if (request.current || current.current.busy) return;
    onOpen(true);updateReview(null);setNotice('');
    const snapshot = await refresh(true);
    if (!snapshot || !current.current.open || current.current.busy) return;
    try {
      const local = parseSharedLayout(current.current.layout);
      updateReview({ local, key: layoutKey(local), remote: snapshot });
    } catch (error) { setProblem(error instanceof Error ? error.message : '배치를 확인해 주세요.'); }
  };
  const save = async () => {
    if (request.current || phase !== 'ready' || current.current.busy) return;
    const previous = baseRef.current, latest = remoteRef.current;
    if (!latest) return;
    if (!previous || latest.revision !== previous.revision) { await prepareReplacement();return; }
    try { await publish(parseSharedLayout(current.current.layout), latest); }
    catch (error) { setProblem(error instanceof Error ? error.message : '배치를 확인해 주세요.');onOpen(true); }
  };
  const confirmReplacement = async () => {
    const selected = reviewRef.current;
    if (!selected || current.current.busy) return;
    if (selected.key !== current.current.key) { setProblem('현재 배치가 바뀌었습니다. 저장할 배치를 다시 확인해 주세요.');return; }
    await publish(selected.local, selected.remote);
  };
  const loadLatest = async () => {
    if (current.current.busy) return;
    const snapshot = await refresh(true);
    if (!snapshot?.layout || current.current.busy || !current.current.open) return;
    const changed = layoutKey(snapshot.layout) !== current.current.key;
    if (!acceptRemote(snapshot, 'load')) return;
    updateReview(null);setProblem('');setNotice(changed ? '내 배치를 백업하고 최신 공용 배치를 불러왔습니다.' : '이미 최신 공용 배치와 같습니다.');
    onNotify('최신 공용 배치를 불러왔습니다.');
  };
  const checkConnection = async () => {
    const snapshot = await refresh(true);
    if (snapshot && (!snapshot.layout || layoutKey(snapshot.layout) === current.current.key) && !reviewRef.current) remember(snapshot);
  };

  const status = saving ? '공용 저장 중' : phase === 'loading' ? '공용 배치 연결 중'
    : phase === 'unconfigured' ? '브라우저 저장 · DB 미연결' : phase === 'offline' ? '공용 연결 확인 필요'
    : conflict ? '공용 배치 버전 다름' : remote?.revision === 0 ? '첫 공용 저장 필요' : dirty ? '공용 저장 전 변경 있음' : '공용 배치 최신';
  const canSave = phase === 'ready' && !!remote && (conflict || dirty) && !busy && !saving && !reading;
  const reviewChanged = !!review && (review.key !== key || review.remote.revision !== remote?.revision);
  const newestBackup = backups[0]?.local ?? legacyBackup;
  return <>
    <button className="button quiet shared-save" aria-label="공용 배치 저장" title={busy ? '배치 또는 속성 수정을 먼저 완료해 주세요.' : status} disabled={!canSave} onClick={() => void save()}><CloudUpload size={15}/><span>{saving ? '저장 중' : '공용 저장'}</span></button>
    <button className={`icon-button shared-status ${conflict || problem ? 'needs-attention' : ''}`} aria-label="공용 배치 관리" title={status} onClick={() => onOpen(true)}>{phase === 'offline' || phase === 'unconfigured' ? <CloudOff size={16}/> : <Cloud size={16}/>}{(dirty || conflict) && <i/>}</button>
    {open && <div className="modal-backdrop" onClick={() => onOpen(false)}><section className="modal shared-modal" role="dialog" aria-modal="true" aria-labelledby="shared-title" onClick={e => e.stopPropagation()}>
      <div className="modal-heading"><h2 id="shared-title">공용 배치</h2><button className="icon-button" aria-label="공용 배치 닫기" autoFocus onClick={() => onOpen(false)}><X size={19}/></button></div>
      <div className="shared-content">
        <p className="shared-state" role="status">{status}</p>
        <p>장비 배치와 방 조명·칸 크기를 함께 저장합니다. 시점·이동 속도·화면 표시 설정은 각자 유지합니다.</p>
        {remote?.layout && !review && <p className="shared-details">공용 장비 {remote.layout.assets.length}개 · 버전 {remote.revision}<br/>마지막 저장 {new Date(remote.updatedAt!).toLocaleString('ko-KR')}</p>}
        {phase === 'ready' && remote?.revision === 0 && <p>아직 공용 배치가 없습니다. 현재 배치를 공용 저장하면 모두 같은 배치로 시작합니다.</p>}
        {conflict && !review && <p className="shared-warning">서버와 이 브라우저의 기준 버전이 다릅니다. 현재 배치는 그대로 유지했습니다. 내 배치를 공용으로 저장하거나 공용 배치를 불러올 수 있습니다.</p>}
        {dirty && !conflict && <p>이 브라우저에만 저장된 변경 사항이 있습니다. 공용 저장을 눌러 공유하세요.</p>}
        {busy && <p>배치 중인 블록이나 속성 수정을 완료하거나 취소한 뒤 공용 저장해 주세요.</p>}
        {problem && <p className="form-error" role="alert">{problem}</p>}
        {notice && <p className="shared-notice" role="status">{notice}</p>}
        {review ? <section className="shared-review" aria-labelledby="shared-review-title">
          <h3 id="shared-review-title">현재 배치를 공용으로 저장할까요?</h3>
          <div className="shared-comparison">
            <div><strong>저장할 현재 배치</strong><span>장비 {review.local.assets.length}개</span><small>이 브라우저에서 작업한 배치</small></div>
            <div><strong>교체할 공용 배치</strong><span>장비 {review.remote.layout?.assets.length ?? 0}개 · 버전 {review.remote.revision}</span><small>{review.remote.updatedAt ? new Date(review.remote.updatedAt).toLocaleString('ko-KR') : '아직 저장된 배치 없음'}</small></div>
          </div>
          <p>공용 배치 전체를 현재 배치로 교체합니다. 두 배치를 먼저 이 브라우저에 백업하며, 다른 브라우저의 미저장 수정본은 자동으로 바꾸지 않습니다.</p>
          {reviewChanged && <p className="shared-warning" role="status">확인 중 배치가 바뀌었습니다. 다시 확인한 뒤 저장해 주세요.</p>}
          <div className="shared-actions">
            {reviewChanged ? <button className="button primary" disabled={busy || reading || saving} onClick={() => void prepareReplacement()}><RefreshCw size={15}/>저장할 배치 다시 확인</button>
              : <button className="button primary" disabled={busy || reading || saving || phase !== 'ready'} onClick={() => void confirmReplacement()}><CloudUpload size={15}/>현재 배치로 교체 저장</button>}
            <button className="button secondary" disabled={saving} onClick={() => updateReview(null)}>취소</button>
            {phase === 'offline' && <button className="button secondary" disabled={reading || saving} onClick={() => void checkConnection()}>연결 확인</button>}
          </div>
        </section> : <div className="shared-actions">
          <button className="button primary" disabled={!canSave} onClick={() => void save()}><CloudUpload size={15}/>현재 배치 공용 저장</button>
          <button className="button secondary" disabled={busy || reading || saving || !remote?.layout} onClick={() => void loadLatest()}><Download size={15}/>최신 공용 배치 불러오기</button>
          <button className="button secondary" disabled={reading || saving} onClick={() => void checkConnection()}><RefreshCw size={15}/>연결 확인</button>
        </div>}
        <div className="shared-actions">
          <button className="button secondary" onClick={() => downloadLayout(layout, 'labspace-current.json')}><Download size={15}/>현재 배치 JSON 내려받기</button>
          {newestBackup && <button className="button secondary" onClick={() => downloadLayout(newestBackup, 'labspace-local-backup.json')}><Download size={15}/>내 배치 백업 내려받기</button>}
        </div>
        {(backups.length > 0 || legacyBackup) && <details className="shared-backups">
          <summary>백업 기록 ({backups.length + (legacyBackup ? 1 : 0)}건)</summary>
          <p>이 브라우저에 보관됩니다. JSON을 내려받은 뒤 지도 도구의 배치 불러오기로 복원할 수 있습니다. 이전 백업은 덮어쓰지 않습니다.</p>
          <ul>{backups.map(saved => <li key={saved.id}>
            <strong>{new Date(saved.createdAt).toLocaleString('ko-KR')} · {saved.reason === 'publish' ? '공용 저장 전' : saved.reason === 'load' ? '공용 불러오기 전' : '공용 자동 반영 전'}</strong>
            <div className="shared-actions">
              <button className="button secondary" onClick={() => downloadLayout(saved.local, `labspace-local-${saved.id}.json`)}><Download size={14}/>내 배치 {saved.local.assets.length}개 JSON</button>
              {saved.remote.layout && <button className="button secondary" onClick={() => downloadLayout(saved.remote.layout!, `labspace-shared-v${saved.remote.revision}-${saved.id}.json`)}><Download size={14}/>공용 v{saved.remote.revision} · {saved.remote.layout.assets.length}개 JSON</button>}
            </div>
          </li>)}{legacyBackup && <li><strong>기존에 보관한 백업</strong><div className="shared-actions"><button className="button secondary" onClick={() => downloadLayout(legacyBackup, 'labspace-before-shared-load.json')}><Download size={14}/>기존 백업 JSON</button></div></li>}</ul>
        </details>}
        <p className="shared-note">다른 사람의 저장 내용을 약 5초마다 확인합니다. 수정 중인 배치는 유지하며, 공용 배치를 반영하기 전에는 기존 배치를 백업합니다.</p>
      </div>
    </section></div>}
  </>;
}
