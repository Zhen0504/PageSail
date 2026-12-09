import { useState } from 'react';
import { Aperture, BookOpen, FileText, Link, Files, Network, Layers, HardDrive, SlidersHorizontal, Info, Moon, PanelLeft } from 'lucide-react';
import type { AppView } from '../lib/navigation';
import { filterDocumentsByActiveCategory } from '../lib/document-category';
import { readHiddenDocumentIds } from '../offline/hiddenDocuments';
import { useAppStore } from '../store/useAppStore';

const categories = [['全部', BookOpen], ['文本类', FileText], ['链接类', Link], ['文件类', Files]] as const;
const destinations = [['tree', '知识图谱', Network], ['archive', '思想织锦', Layers], ['resources', '资源管理', HardDrive], ['settings', '偏好设置', SlidersHorizontal]] as const;

export function TabletSidebar({ view, navigate, about }: {
  view: AppView; navigate: (view: AppView) => void; about: () => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const { documents, activeCategory, setCategory, toggleTheme, theme } = useAppStore();
  const hidden = new Set(readHiddenDocumentIds());
  const visible = documents.filter(doc => !hidden.has(doc.id));
  const current = view === 'restore' || view === 'audio-resources' ? 'resources' : view;
  return <aside className="tablet-sidebar" data-collapsed={collapsed} aria-label="主导航">
    <button aria-expanded={!collapsed} aria-label={collapsed ? '展开侧边栏' : '收起侧边栏'} onClick={() => setCollapsed(!collapsed)}>
      {!collapsed && <><Aperture size={22}/>知境 / PageSail</>}<PanelLeft size={20}/>
    </button>
    {!collapsed && <>
      <h2>资料库</h2>
      {categories.map(([name, Icon]) => <button key={name} aria-pressed={view === 'home' && name === activeCategory}
        onClick={() => { setCategory(name); navigate('home'); }}>
        <Icon size={20}/>{name === '全部' ? '全部文档' : name}<small>{filterDocumentsByActiveCategory(visible, name).length}</small>
      </button>)}
      <h2>探索</h2>
      {destinations.map(([target, label, Icon]) => <div key={target}>
        {target === 'resources' && <h2>管理</h2>}
        <button aria-current={current === target ? 'page' : undefined} onClick={() => navigate(target)}><Icon size={20}/>{label}</button>
      </div>)}
      <button onClick={about}><Info size={20}/>关于知境</button>
      <button className="sidebar-theme" aria-pressed={theme === 'dark'} onClick={toggleTheme}><Moon size={20}/>外观</button>
    </>}
  </aside>;
}
