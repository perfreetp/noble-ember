import { useEffect, useState } from 'react';
import { isOnline, subscribe, getDrafts } from '../lib/offlineQueue';
import { networkSim } from '../lib/httpClient';

/** 实时网络状态（真实在线状态 + 模拟开关） */
export function useOnline() {
  const [online, setOnline] = useState(isOnline());
  useEffect(() => {
    const update = () => setOnline(isOnline());
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    window.addEventListener('app:online', update);
    const onStorage = (e) => {
      if (e.key === 'rehab.sim.v1') update();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
      window.removeEventListener('app:online', update);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  return online;
}

/** 离线草稿列表实时订阅 */
export function useDrafts() {
  const [drafts, setDrafts] = useState(getDrafts());
  useEffect(() => subscribe(setDrafts), []);
  return drafts;
}

export { networkSim };
