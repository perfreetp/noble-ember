import { useSync } from '../store.js';
import { flushQueue } from '../lib/sync.js';
import { SyncIcon, SignalOffIcon, WifiIcon, AlertIcon } from './icons.jsx';

/** 顶栏同步状态胶囊：在线状态 / 待同步条数 / 冲突入口 / 手动同步 */
export default function SyncPill() {
  const { online, syncing, pendingCount, conflictCount, lastSyncAt, set } = useSync();

  if (!online) {
    return (
      <span className="sync-pill sync-offline" title="当前无网络，打卡保存在本机队列">
        <SignalOffIcon width={17} height={17} />
        <span>离线模式</span>
        {pendingCount > 0 && <b className="pill-badge">{pendingCount}</b>}
      </span>
    );
  }

  if (conflictCount > 0) {
    return (
      <button type="button" className="sync-pill sync-conflict" onClick={() => set({ conflictGateOpen: true })} title="查看待裁决冲突">
        <AlertIcon width={17} height={17} />
        <span>冲突</span>
        <b className="pill-badge">{conflictCount}</b>
      </button>
    );
  }

  return (
    <button
      type="button"
      className={`sync-pill ${syncing ? 'sync-busy' : pendingCount > 0 ? 'sync-pending' : 'sync-ok'}`}
      onClick={() => flushQueue({ manual: true })}
      title={lastSyncAt ? `上次同步 ${new Date(lastSyncAt).toLocaleTimeString()}` : '点击立即同步'}
    >
      <SyncIcon width={17} height={17} className={syncing ? 'spin' : ''} />
      {syncing ? <span>同步中…</span>
        : pendingCount > 0 ? <span>待同步 {pendingCount}</span>
        : <><WifiIcon width={15} height={15} /><span>已同步</span></>}
      {pendingCount > 0 && !syncing && <b className="pill-badge">{pendingCount}</b>}
    </button>
  );
}
