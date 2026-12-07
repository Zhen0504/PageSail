import assert from 'node:assert/strict';
import test from 'node:test';

import type { DocumentItem } from '../types/document';
import {
  REMOTE_DELETE_FAILED_MESSAGE,
  deleteDocumentFromCloud,
  removeDocumentFromThisDevice,
} from './documentResourceActions';

const createDocument = (): DocumentItem => ({
  id: 'doc-1',
  device_uuid: 'device-1',
  title: '资源治理文章',
  raw_content: '正文',
  created_at: null,
});

test('removeDocumentFromThisDevice only clears local resources and never calls remote delete', async () => {
  const calls: string[] = [];
  const hiddenIds = ['doc-1'];
  const document = createDocument();

  const notice = await removeDocumentFromThisDevice(document, {
    hideDocumentLocally: (docId) => calls.push(`hide:${docId}`),
    readHiddenDocumentIds: () => hiddenIds,
    setHiddenDocumentIds: (docIds) => calls.push(`set-hidden:${docIds.join(',')}`),
    clearLocalDocumentResources: async (doc) => calls.push(`clear-local:${doc.id}`),
  });

  assert.deepEqual(notice, {
    docId: 'doc-1',
    title: '资源治理文章',
    remoteDeleted: false,
  });
  assert.deepEqual(calls, ['hide:doc-1', 'set-hidden:doc-1', 'clear-local:doc-1']);
  assert.equal(calls.includes('delete-remote'), false);
});

test('deleteDocumentFromCloud deletes remote first, restores hidden marker, then clears local resources', async () => {
  const calls: string[] = [];
  const document = createDocument();

  const result = await deleteDocumentFromCloud(document, {
    deleteRemoteDocument: async (docId) => calls.push(`delete-remote:${docId}`),
    restoreDocumentLocally: (docId) => calls.push(`restore-hidden:${docId}`),
    readHiddenDocumentIds: () => [],
    setHiddenDocumentIds: (docIds) => calls.push(`set-hidden:${docIds.join(',')}`),
    clearLocalDocumentResources: async (doc) => calls.push(`clear-local:${doc.id}`),
    fetchDocumentsSilently: async () => calls.push('fetch-documents'),
    enterAutoNetworkBackoff: () => calls.push('backoff'),
  });

  assert.deepEqual(result.notice, {
    docId: 'doc-1',
    title: '资源治理文章',
    remoteDeleted: true,
  });
  assert.equal(result.errorMessage, undefined);
  assert.deepEqual(calls, [
    'delete-remote:doc-1',
    'restore-hidden:doc-1',
    'set-hidden:',
    'clear-local:doc-1',
    'fetch-documents',
  ]);
});

test('deleteDocumentFromCloud still attempts remote delete when auto network gate is unavailable', async () => {
  const calls: string[] = [];

  const result = await deleteDocumentFromCloud(createDocument(), {
    deleteRemoteDocument: async (docId) => calls.push(`delete-remote:${docId}`),
    restoreDocumentLocally: (docId) => calls.push(`restore-hidden:${docId}`),
    readHiddenDocumentIds: () => [],
    setHiddenDocumentIds: (docIds) => calls.push(`set-hidden:${docIds.join(',')}`),
    clearLocalDocumentResources: async (doc) => calls.push(`clear-local:${doc.id}`),
    fetchDocumentsSilently: async () => calls.push('fetch-documents'),
    enterAutoNetworkBackoff: () => calls.push('backoff'),
  });

  assert.equal(result.errorMessage, undefined);
  assert.deepEqual(result.notice, {
    docId: 'doc-1',
    title: '资源治理文章',
    remoteDeleted: true,
  });
  assert.deepEqual(calls, [
    'delete-remote:doc-1',
    'restore-hidden:doc-1',
    'set-hidden:',
    'clear-local:doc-1',
    'fetch-documents',
  ]);
});

test('deleteDocumentFromCloud remote failure enters backoff and leaves local resources untouched', async () => {
  const calls: string[] = [];

  const result = await deleteDocumentFromCloud(createDocument(), {
    deleteRemoteDocument: async (docId) => {
      calls.push(`delete-remote:${docId}`);
      throw new Error('network down');
    },
    restoreDocumentLocally: (docId) => calls.push(`restore-hidden:${docId}`),
    readHiddenDocumentIds: () => [],
    setHiddenDocumentIds: (docIds) => calls.push(`set-hidden:${docIds.join(',')}`),
    clearLocalDocumentResources: async (doc) => calls.push(`clear-local:${doc.id}`),
    fetchDocumentsSilently: async () => calls.push('fetch-documents'),
    enterAutoNetworkBackoff: () => calls.push('backoff'),
  });

  assert.equal(result.errorMessage, REMOTE_DELETE_FAILED_MESSAGE);
  assert.equal(result.notice, undefined);
  assert.deepEqual(calls, ['delete-remote:doc-1', 'backoff']);
});
