import { useState } from 'react';
import { configurePodcast, defaultBase, profile, useVerifiedService, verifiedServices } from '../lib/podcastBackend';

export default function PodcastServiceSettings() {
  const [kind, setKind] = useState<'default' | 'server' | 'independent'>(profile?.kind || 'default');
  const [address, setAddress] = useState(profile?.base || defaultBase);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    setBusy(true);
    setError('');
    try { await configurePodcast(kind, address, code); }
    catch (e) { setError(e instanceof Error ? e.message : '无法保存播客服务'); }
    finally { setBusy(false); }
  }
  return <details className="mt-4 rounded-xl border border-current/10 p-3 text-sm">
    <summary className="cursor-pointer font-medium">播客服务</summary>
    <div className="mt-3 grid gap-3">
      {profile?.instance && <p>当前服务 · {profile.instance}</p>}
      {verifiedServices().some(item => item.base !== profile?.base) && <label>已验证服务
        <select className="block w-full rounded-lg border p-2 text-black" value="" onChange={e => {
          try { useVerifiedService(e.target.value); } catch (err) { setError((err as Error).message); }
        }}>
          <option value="">切换到已保存的地址</option>
          {verifiedServices().filter(item => item.base !== profile?.base).map(item =>
            <option key={item.base} value={item.base}>{item.instance} · {item.base}</option>)}
        </select>
      </label>}
      <label>生成方式
        <select className="block w-full rounded-lg border p-2 text-black" value={kind}
          onChange={e => setKind(e.target.value as typeof kind)}>
          <option value="default">安装包默认配置</option><option value="independent">独立播客服务</option>
          <option value="server">团队服务器任务</option>
        </select>
      </label>
      {kind === 'independent' && <>
        <label>服务地址<input type="url" className="block w-full rounded-lg border p-2 text-black"
          value={address} onChange={e => { setAddress(e.target.value); setCode(''); }} placeholder="https://tts.example.org/" /></label>
        <label>访问码<input type="password" autoComplete="off" className="block w-full rounded-lg border p-2 text-black"
          value={code} onChange={e => setCode(e.target.value)} placeholder="已保存的地址可留空" /></label>
      </>}
      <button type="button" disabled={busy} className="justify-self-start rounded-full px-4 py-2 text-white bg-violet-700"
        onClick={save}>{busy ? '正在保存…' : kind === 'independent' ? '验证并启用' : '启用配置'}</button>
      {error && <p role="alert">{error}</p>}
    </div>
  </details>;
}
