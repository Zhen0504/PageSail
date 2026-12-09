import { useState, useEffect, useRef, useCallback, startTransition, lazy, Suspense } from 'react';
import { TabletSidebar } from './components/TabletSidebar';
import { AboutDialog } from './components/AboutDialog';
import Home from './pages/Home';
import { useAppStore } from './store/useAppStore';
import { fetchHealth } from './api/system';
import { hydrateCachedDocumentsFromIndexedDb } from './offline/documentRepository';
import { hydrateLocalVectorStoreFromIndexedDb } from './offline/vectorStore';
import {
  applyNavigationTransition,
  getBackTarget,
  getRootNavState,
  getViewNavState,
  isReadVerseNavState,
  isHomeView,
  type AppView,
} from './lib/navigation';

const Reader = lazy(() => import('./pages/Reader'));
const Player = lazy(() => import('./pages/Player'));
const InsightTree = lazy(() => import('./pages/InsightTree'));
const MindSyncArchive = lazy(() => import('./pages/MindSyncArchive'));
const VectorRestoreCenter = lazy(() => import('./pages/VectorRestoreCenter'));
const ResourceManagement = lazy(() => import('./pages/ResourceManagement'));
const AudioResourceManagement = lazy(() => import('./pages/AudioResourceManagement'));
const Settings = lazy(() => import('./pages/Settings'));

function RouteFallback() {
  return (
    <div className="min-h-screen bg-slate-50 px-5 py-6 text-slate-500 dark:bg-slate-950 dark:text-slate-400">
      <div className="mx-auto h-2 w-24 rounded-full bg-slate-200 dark:bg-slate-800" />
    </div>
  );
}

export default function App() {
  const [currentView, setCurrentView] = useState<AppView>('home');
  const {
    theme,
    audioUrl,
    isPlaying,
    currentTime,
    handleAudioEnded,
    syncTime,
    setDuration,
    setDrawerOpen,
    isDrawerOpen,
    pausePlayback,
    setAudioError,
    currentAudioKind,
    setCurrentReadingDocument,
    ensureDocumentDetail,
  } = useAppStore();
  const [aboutOpen, setAboutOpen] = useState(false);
  const showAbout = (open: boolean) => {
    if (open && !aboutOpen) {
      window.history.pushState({ ...window.history.state, about: true }, '');
      setAboutOpen(true);
    } else if (!open) {
      setAboutOpen(false);
      if (window.history.state?.about) window.history.back();
    }
  };
  const audioRef = useRef<HTMLAudioElement>(null);
  const currentViewRef = useRef<AppView>('home');
  const navTransitionRef = useRef<Promise<void>>(Promise.resolve());
  const mountedRef = useRef(false);
  const backFallbackTimerRef = useRef<number | null>(null);
  const backInFlightRef = useRef(false);

  useEffect(() => {
    currentViewRef.current = currentView;
  }, [currentView]);

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);

  useEffect(() => {
    if (audioRef.current) {
      if (isPlaying) {
        const playingUrl = audioUrl;
        audioRef.current.play().catch(() => {
          if (useAppStore.getState().audioUrl === playingUrl) {
            setAudioError('音频播放失败，请检查网络或重新下载后重试');
          }
        });
      } else {
        audioRef.current.pause();
      }
    }
  }, [isPlaying, audioUrl, setAudioError]);

  useEffect(() => {
    if (audioRef.current) {
      if (Math.abs(audioRef.current.currentTime - currentTime) > 0.5) {
        audioRef.current.currentTime = currentTime;
      }
    }
  }, [currentTime]);

  useEffect(() => {
    fetchHealth().catch((error) => {
      console.error('[System] Health check request failed', error);
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    void import('./lib/ragQaHooks')
      .then(({ installRagQaHooks }) => {
        if (!cancelled) {
          installRagQaHooks();
        }
      })
      .catch((error) => {
        console.warn('[RAG QA] Failed to install dev hooks', error);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const documents = await hydrateCachedDocumentsFromIndexedDb().catch(() => []);
      await hydrateLocalVectorStoreFromIndexedDb().catch(() => null);
      if (cancelled || documents.length === 0) {
        return;
      }
      const state = useAppStore.getState();
      if (state.documents.length === 0 || state.isUsingOfflineDocuments) {
        state.hydrateDocumentsFromCache({ markOffline: true });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const handleTimeUpdate = () => {
    if (audioRef.current) {
      syncTime(audioRef.current.currentTime);
    }
  };

  const handleLoadedMetadata = () => {
    if (audioRef.current) {
      setDuration(audioRef.current.duration);
    }
  };

  const runTransition = useCallback((task: () => Promise<void>) => {
    navTransitionRef.current = navTransitionRef.current.then(task).catch((error) => {
      console.error('[Navigation] transition failed', error);
    });
    return navTransitionRef.current;
  }, []);

  const navigateTo = useCallback((nextView: AppView) => {
    const from = currentViewRef.current;
    if (from === nextView) {
      return;
    }

    if (typeof window !== 'undefined') {
      if (isHomeView(nextView)) {
        window.history.replaceState(getRootNavState(), '');
      } else {
        window.history.pushState(getViewNavState(nextView), '');
      }
    }

    startTransition(() => setCurrentView(nextView));
  }, []);

  const backToTarget = useCallback((from: AppView, target: AppView, reason: 'history' | 'button' | 'fallback') => {
    return runTransition(async () => {
      await applyNavigationTransition({ from, to: target, reason });
      startTransition(() => setCurrentView(target));
      if (typeof window !== 'undefined' && reason !== 'history') {
        if (isHomeView(target)) {
          window.history.replaceState(getRootNavState(), '');
        } else {
          window.history.pushState(getViewNavState(target), '');
        }
      }
    });
  }, [runTransition]);

  const requestBack = useCallback(() => {
    // Priority 1: close any open drawer/overlay before navigating back.
    if (useAppStore.getState().isDrawerOpen) {
      setDrawerOpen(false);
      return;
    }

    const from = currentViewRef.current;
    const target = getBackTarget(from, useAppStore.getState().currentAudioKind);
    if (!target) {
      return;
    }

    // Prevent rapid re-entry while a previous transition is still in flight.
    if (backInFlightRef.current) {
      return;
    }
    backInFlightRef.current = true;
    const clearInFlight = () => {
      backInFlightRef.current = false;
    };

    if (typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back();
      if (backFallbackTimerRef.current !== null) {
        window.clearTimeout(backFallbackTimerRef.current);
      }
      backFallbackTimerRef.current = window.setTimeout(() => {
        backFallbackTimerRef.current = null;
        clearInFlight();
        if (currentViewRef.current === from) {
          void backToTarget(from, target, 'fallback');
        }
      }, 250);
      // If popstate fires before the timeout, clearInFlight is called in handlePopState.
      return;
    }

    void backToTarget(from, target, 'fallback').finally(clearInFlight);
  }, [backToTarget, setDrawerOpen]);

  useEffect(() => {
    if (mountedRef.current) {
      return;
    }
    mountedRef.current = true;
    if (typeof window !== 'undefined') {
      window.history.replaceState(getRootNavState(), '');
    }
  }, []);

  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      setAboutOpen(false);
      // Clear both the fallback timer and the in-flight guard on genuine popstate.
      if (backFallbackTimerRef.current !== null) {
        window.clearTimeout(backFallbackTimerRef.current);
        backFallbackTimerRef.current = null;
      }
      backInFlightRef.current = false;

      const from = currentViewRef.current;
      const navState = isReadVerseNavState(event.state) ? event.state : getRootNavState();
      const target =
        navState.kind === 'root'
          ? 'home'
          : navState.view;

      if (from === target) {
        return;
      }

      const fallbackTarget = getBackTarget(from, useAppStore.getState().currentAudioKind);
      const resolvedTarget = target ?? fallbackTarget;
      if (!resolvedTarget) {
        return;
      }

      void backToTarget(from, resolvedTarget, 'history');
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (backFallbackTimerRef.current !== null) {
        window.clearTimeout(backFallbackTimerRef.current);
        backFallbackTimerRef.current = null;
      }
    };
  }, [backToTarget]);

  useEffect(() => {
    if (currentView === 'home') {
      setDrawerOpen(false);
    }
  }, [currentView, setDrawerOpen]);

  useEffect(() => {
    if (currentAudioKind === 'mind_sync' && currentView !== 'player' && isPlaying) {
      pausePlayback();
    }
  }, [currentView, isPlaying, pausePlayback, currentAudioKind]);

  return (
    <>
      {audioUrl && (
        <audio
          ref={audioRef}
          src={audioUrl}
          onEnded={handleAudioEnded}
          onTimeUpdate={handleTimeUpdate}
          onLoadedMetadata={handleLoadedMetadata}
          onError={() => setAudioError('音频文件无法播放，请检查网络或重新下载后重试')}
          className="hidden"
        />
      )}
      {!['reader', 'player', 'tree'].includes(currentView) && <TabletSidebar view={currentView} navigate={navigateTo} about={() => showAbout(true)} />}
      <div className="page-content">
      {currentView === 'home' && <Home onNavigate={navigateTo} isAboutOpen={aboutOpen} setIsAboutOpen={showAbout} />}
      <Suspense fallback={<RouteFallback />}>
        {currentView === 'reader' && <Reader onNavigate={navigateTo} onBack={requestBack} />}
        {currentView === 'player' && <Player onNavigate={navigateTo} onBack={requestBack} />}
        {currentView === 'tree' && (
          <InsightTree
            onBack={requestBack}
            onOpenDocument={(doc) => {
              void ensureDocumentDetail(doc).then((detailedDocument) => {
                if (!detailedDocument) {
                  return;
                }
                setCurrentReadingDocument(detailedDocument);
                navigateTo('reader');
              }).catch((error) => {
                console.warn('[App] ensureDocumentDetail failed in onOpenDocument', error);
              });
            }}
          />
        )}
        {currentView === 'archive' && <MindSyncArchive onNavigate={navigateTo} onBack={requestBack} />}
        {currentView === 'restore' && <VectorRestoreCenter onBack={requestBack} />}
        {currentView === 'resources' && <ResourceManagement onNavigate={navigateTo} onBack={requestBack} />}
        {currentView === 'audio-resources' && (
          <AudioResourceManagement onBack={requestBack} />
        )}
        {currentView === 'settings' && <Settings onBack={requestBack} />}
      </Suspense>
      <AboutDialog open={aboutOpen} isDarkMode={theme === 'dark'} onClose={() => showAbout(false)} />
      </div>
    </>
  );
}
