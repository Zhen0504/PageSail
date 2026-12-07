import type { DocumentItem } from '../types/document';

export type DocumentResourceNotice = {
  docId: string;
  title: string;
  remoteDeleted: boolean;
};

export type DocumentResourceActionResult = {
  notice?: DocumentResourceNotice;
  errorMessage?: string;
};

export type LocalDocumentResourceDeps = {
  hideDocumentLocally: (docId: string) => void;
  readHiddenDocumentIds: () => string[];
  setHiddenDocumentIds: (docIds: string[]) => void;
  clearLocalDocumentResources: (document: DocumentItem) => Promise<unknown>;
};

export type RemoteDocumentDeleteDeps = {
  deleteRemoteDocument: (docId: string) => Promise<unknown>;
  restoreDocumentLocally: (docId: string) => void;
  readHiddenDocumentIds: () => string[];
  setHiddenDocumentIds: (docIds: string[]) => void;
  clearLocalDocumentResources: (document: DocumentItem) => Promise<unknown>;
  fetchDocumentsSilently: () => Promise<unknown>;
  enterAutoNetworkBackoff: () => void;
};

export const REMOTE_DELETE_FAILED_MESSAGE =
  '删除云端文章失败，请检查网络后重试；如果只是释放本机空间，请选择“仅清理本机资源”。';

export const removeDocumentFromThisDevice = async (
  document: DocumentItem,
  deps: LocalDocumentResourceDeps,
): Promise<DocumentResourceNotice> => {
  deps.hideDocumentLocally(document.id);
  deps.setHiddenDocumentIds(deps.readHiddenDocumentIds());
  await deps.clearLocalDocumentResources(document);
  return {
    docId: document.id,
    title: document.title,
    remoteDeleted: false,
  };
};

export const deleteDocumentFromCloud = async (
  document: DocumentItem,
  deps: RemoteDocumentDeleteDeps,
): Promise<DocumentResourceActionResult> => {
  try {
    await deps.deleteRemoteDocument(document.id);
    deps.restoreDocumentLocally(document.id);
    deps.setHiddenDocumentIds(deps.readHiddenDocumentIds());
    await deps.clearLocalDocumentResources(document);
    try {
      await deps.fetchDocumentsSilently();
    } catch {
      // Local cache cleanup already hides stale content from this session.
    }
    return {
      notice: {
        docId: document.id,
        title: document.title,
        remoteDeleted: true,
      },
    };
  } catch {
    deps.enterAutoNetworkBackoff();
    return { errorMessage: REMOTE_DELETE_FAILED_MESSAGE };
  }
};
