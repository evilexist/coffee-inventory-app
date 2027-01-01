import {
  addBeanReducer,
  canSelectBeanImage,
  createInitialAddBeanState,
  describeApiError,
  getFieldHint,
  isAddBeanBusy,
  type AddBeanEvent,
  type AddBeanState
} from './addBeanMachine';
import type { BeanRecognitionData, PreparedBeanImage } from '../types';

const PREPARED: PreparedBeanImage = {
  base64: 'AAAA',
  mimeType: 'image/jpeg',
  sizeBytes: 3,
  width: 1600,
  height: 1200,
  previewUrl: 'data:image/jpeg;base64,AAAA'
};

const DATA: BeanRecognitionData = {
  name: '识别豆名',
  brandRoaster: 'NAIZUI',
  originCountry: '埃塞俄比亚',
  originRegion: 'Hurre',
  producer: null,
  altitude: null,
  variety: '74158',
  process: '其他',
  processCustom: '双重发酵水洗',
  roastLevel: '浅度烘焙',
  agtron: 95,
  roastDate: '2026-12-29',
  flavorNotes: ['茉莉'],
  bagWeightGrams: 100,
  notes: null,
  confidence: {
    name: 0.5,
    brandRoaster: 0.9,
    originCountry: 0.9,
    originRegion: 0.9,
    producer: 0.9,
    altitude: 0.9,
    variety: 0.9,
    process: 0.9,
    processCustom: 0.9,
    roastLevel: 0.9,
    agtron: 0.9,
    roastDate: 0.9,
    flavorNotes: 0.9,
    bagWeightGrams: 0.9,
    notes: 0.9
  },
  rawText: '包装原文',
  warnings: ['提醒一条']
};

function apply(state: AddBeanState, ...events: AddBeanEvent[]): AddBeanState {
  return events.reduce((current, event) => addBeanReducer(current, event), state);
}

function recognizedState(): AddBeanState {
  const initial = createInitialAddBeanState();
  const selected = addBeanReducer(initial, { type: 'SELECT_IMAGE' });
  const ready = addBeanReducer(selected, {
    type: 'IMAGE_READY',
    requestId: selected.requestId,
    image: PREPARED
  });
  return addBeanReducer(ready, {
    type: 'RECOGNITION_SUCCESS',
    requestId: ready.requestId,
    data: DATA
  });
}

describe('addBeanMachine', () => {
  it('starts idle with default form and empty recognition state', () => {
    const state = createInitialAddBeanState();
    expect(state.status).toBe('idle');
    expect(state.form.roastLevel).toBe('中度烘焙');
    expect(state.form.process).toBe('日晒');
    expect(state.requestId).toBe(0);
    expect(isAddBeanBusy(state.status)).toBe(false);
    expect(canSelectBeanImage(state.status)).toBe(true);
  });

  it('runs SELECT_IMAGE -> preparing -> IMAGE_READY -> recognizing -> recognized', () => {
    const selected = addBeanReducer(createInitialAddBeanState(), { type: 'SELECT_IMAGE' });
    expect(selected.status).toBe('preparing');
    expect(selected.requestId).toBe(1);
    expect(isAddBeanBusy(selected.status)).toBe(true);
    expect(canSelectBeanImage(selected.status)).toBe(false);
    expect(selected.form).toEqual(createInitialAddBeanState().form);

    // 过期 requestId 被丢弃
    const staleReady = addBeanReducer(selected, {
      type: 'IMAGE_READY',
      requestId: 0,
      image: PREPARED
    });
    expect(staleReady).toBe(selected);

    const ready = addBeanReducer(selected, {
      type: 'IMAGE_READY',
      requestId: 1,
      image: PREPARED
    });
    expect(ready.status).toBe('recognizing');
    expect(ready.preparedImage).toBe(PREPARED);
    expect(ready.previewUrl).toBe(PREPARED.previewUrl);

    const staleSuccess = addBeanReducer(ready, {
      type: 'RECOGNITION_SUCCESS',
      requestId: 0,
      data: DATA
    });
    expect(staleSuccess).toBe(ready);

    const recognized = addBeanReducer(ready, {
      type: 'RECOGNITION_SUCCESS',
      requestId: 1,
      data: DATA
    });
    expect(recognized.status).toBe('recognized');
    expect(recognized.form.name).toBe('识别豆名');
    expect(recognized.form.process).toBe('其他');
    expect(recognized.form.processCustom).toBe('双重发酵水洗');
    expect(recognized.form.stock).toBe('100');
    expect(recognized.warnings).toEqual(['提醒一条']);
    expect(recognized.rawText).toBe('包装原文');
    expect(recognized.pendingFields).toEqual(['name']);
    expect(getFieldHint(recognized, 'name')).toBe('待确认');
    expect(getFieldHint(recognized, 'producer')).toBe('未识别');
    expect(getFieldHint(recognized, 'brandRoaster')).toBe('');
    expect(recognized.unrecognizedFields).toEqual(
      expect.arrayContaining(['producer', 'altitude', 'description'])
    );
  });

  it('handles image preparation failure and keeps manual form values', () => {
    const state = apply(
      createInitialAddBeanState(),
      { type: 'SELECT_IMAGE' },
      { type: 'FIELD_CHANGE', field: 'name', value: '手填' }
    );
    const failed = addBeanReducer(state, {
      type: 'IMAGE_FAILED',
      requestId: state.requestId,
      error: { code: 'HEIC_UNSUPPORTED', message: '不支持 HEIC' }
    });
    expect(failed.status).toBe('idle');
    expect(failed.preparedImage).toBeNull();
    expect(failed.previewUrl).toBeNull();
    expect(failed.error).toEqual({ code: 'HEIC_UNSUPPORTED', message: '不支持 HEIC' });
    expect(failed.form.name).toBe('手填');

    const staleFailed = addBeanReducer(state, {
      type: 'IMAGE_FAILED',
      requestId: state.requestId + 5,
      error: { code: 'X', message: 'x' }
    });
    expect(staleFailed).toBe(state);
  });

  it('supports cancel and ignores late recognition responses', () => {
    const selected = addBeanReducer(createInitialAddBeanState(), { type: 'SELECT_IMAGE' });
    const ready = addBeanReducer(selected, {
      type: 'IMAGE_READY',
      requestId: selected.requestId,
      image: PREPARED
    });
    const cancelled = addBeanReducer(ready, { type: 'CANCEL_RECOGNITION' });
    expect(cancelled.status).toBe('idle');
    expect(cancelled.requestId).toBe(ready.requestId + 1);
    // 预览与压缩图仍保留，可手动填表并保存图片
    expect(cancelled.previewUrl).toBe(PREPARED.previewUrl);
    expect(cancelled.preparedImage).toBe(PREPARED);

    const late = addBeanReducer(cancelled, {
      type: 'RECOGNITION_SUCCESS',
      requestId: ready.requestId,
      data: DATA
    });
    expect(late).toBe(cancelled);
    expect(late.form.name).toBe('');

    // cancel when idle is a no-op
    expect(addBeanReducer(cancelled, { type: 'CANCEL_RECOGNITION' })).toBe(cancelled);

    // 取消后仍保留压缩图，可重新发起识别
    const retried = addBeanReducer(cancelled, { type: 'RETRY_RECOGNITION' });
    expect(retried.status).toBe('recognizing');
    expect(retried.requestId).toBe(cancelled.requestId + 1);
  });

  it('handles recognition failure and retry', () => {
    const selected = addBeanReducer(createInitialAddBeanState(), { type: 'SELECT_IMAGE' });
    const ready = addBeanReducer(selected, {
      type: 'IMAGE_READY',
      requestId: selected.requestId,
      image: PREPARED
    });
    const failed = addBeanReducer(ready, {
      type: 'RECOGNITION_FAILED',
      requestId: ready.requestId,
      error: { code: 'MODEL_TIMEOUT', message: '识图超时' }
    });
    expect(failed.status).toBe('recognitionFailed');
    expect(failed.error?.code).toBe('MODEL_TIMEOUT');
    expect(failed.preparedImage).toBe(PREPARED);

    const retried = addBeanReducer(failed, { type: 'RETRY_RECOGNITION' });
    expect(retried.status).toBe('recognizing');
    expect(retried.requestId).toBe(failed.requestId + 1);
    expect(retried.error).toBeNull();

    const success = addBeanReducer(retried, {
      type: 'RECOGNITION_SUCCESS',
      requestId: retried.requestId,
      data: DATA
    });
    expect(success.status).toBe('recognized');
  });

  it('does not overwrite fields manually changed while recognizing and clears hints on edit', () => {
    const selected = addBeanReducer(createInitialAddBeanState(), { type: 'SELECT_IMAGE' });
    const ready = addBeanReducer(selected, {
      type: 'IMAGE_READY',
      requestId: selected.requestId,
      image: PREPARED
    });
    const edited = addBeanReducer(ready, {
      type: 'FIELD_CHANGE',
      field: 'name',
      value: '识别中手改'
    });
    expect(edited.dirtyFields).toContain('name');
    expect(edited.form.name).toBe('识别中手改');

    const success = addBeanReducer(edited, {
      type: 'RECOGNITION_SUCCESS',
      requestId: edited.requestId,
      data: DATA
    });
    expect(success.form.name).toBe('识别中手改');
    expect(success.pendingFields).not.toContain('name');

    expect(getFieldHint(success, 'producer')).toBe('未识别');
    // 手改过的名称不标待确认
    expect(getFieldHint(success, 'name')).toBe('');

    const changed = addBeanReducer(success, {
      type: 'FIELD_CHANGE',
      field: 'producer',
      value: '手动庄园'
    });
    expect(changed.unrecognizedFields).not.toContain('producer');
    expect(getFieldHint(changed, 'producer')).toBe('');
    // 其余未识别字段保留
    expect(getFieldHint(changed, 'altitude')).toBe('未识别');

    const editedName = addBeanReducer(changed, {
      type: 'FIELD_CHANGE',
      field: 'name',
      value: '确认名称'
    });
    expect(editedName.pendingFields).not.toContain('name');
    expect(getFieldHint(editedName, 'name')).toBe('');
  });

  it('clears processCustom hint when process is manually changed', () => {
    const recognized = recognizedState();
    const state = {
      ...recognized,
      pendingFields: ['process', 'processCustom'] as any
    };
    const changed = addBeanReducer(state, {
      type: 'FIELD_CHANGE',
      field: 'process',
      value: '水洗'
    });
    expect(changed.form.process).toBe('水洗');
    expect(changed.pendingFields).not.toContain('process');
    expect(changed.pendingFields).not.toContain('processCustom');
  });

  it('uploads before creating and reuses uploaded imageUrl after create failure', () => {
    const initial = recognizedState();
    const started = addBeanReducer(initial, { type: 'SAVE_START' });
    expect(started.status).toBe('uploading');
    expect(started.uploadError).toBeNull();
    expect(started.createError).toBeNull();

    const uploaded = addBeanReducer(started, {
      type: 'UPLOAD_SUCCESS',
      imageUrl: 'https://store.public.blob.example/beans/x.jpg'
    });
    expect(uploaded.status).toBe('creating');
    expect(uploaded.uploadedImageUrl).toBe(
      'https://store.public.blob.example/beans/x.jpg'
    );

    const createFailed = addBeanReducer(uploaded, {
      type: 'CREATE_FAILED',
      error: '保存失败'
    });
    expect(createFailed.status).toBe('createFailed');
    expect(createFailed.uploadedImageUrl).toBe(uploaded.uploadedImageUrl);
    expect(createFailed.createError).toBe('保存失败');

    // 重试保存：已有 imageUrl，不再进入 uploading
    const retried = addBeanReducer(createFailed, { type: 'SAVE_START' });
    expect(retried.status).toBe('creating');
    expect(retried.createError).toBeNull();
    expect(retried.uploadedImageUrl).toBe(uploaded.uploadedImageUrl);

    const saved = addBeanReducer(retried, { type: 'CREATE_SUCCESS' });
    expect(saved.status).toBe('saved');
    expect(saved.saved).toBe(true);
    expect(isAddBeanBusy(saved.status)).toBe(false);
    expect(canSelectBeanImage(saved.status)).toBe(false);
  });

  it('handles upload failure and retry', () => {
    const started = addBeanReducer(recognizedState(), { type: 'SAVE_START' });
    const failed = addBeanReducer(started, {
      type: 'UPLOAD_FAILED',
      error: '图片上传失败'
    });
    expect(failed.status).toBe('uploadFailed');
    expect(failed.uploadError).toBe('图片上传失败');
    expect(failed.uploadedImageUrl).toBeNull();
    expect(failed.preparedImage).toBe(PREPARED);
    expect(canSelectBeanImage(failed.status)).toBe(true);

    const retried = addBeanReducer(failed, { type: 'SAVE_START' });
    expect(retried.status).toBe('uploading');
    expect(retried.uploadError).toBeNull();
  });

  it('skips upload when no image was chosen (old manual flow)', () => {
    const state = apply(
      createInitialAddBeanState(),
      { type: 'FIELD_CHANGE', field: 'name', value: '手动豆' },
      { type: 'SAVE_START' }
    );
    expect(state.status).toBe('creating');
    expect(state.uploadedImageUrl).toBeNull();
    const failed = addBeanReducer(state, { type: 'CREATE_FAILED', error: 'err' });
    expect(failed.status).toBe('createFailed');
    const retried = addBeanReducer(failed, { type: 'SAVE_START' });
    expect(retried.status).toBe('creating');
    const saved = addBeanReducer(retried, { type: 'CREATE_SUCCESS' });
    expect(saved.status).toBe('saved');
  });

  it('removes selected image and recognition state but keeps manual form for non-blocking entry', () => {
    const recognized = apply(
      recognizedState(),
      { type: 'FIELD_CHANGE', field: 'name', value: '手填保留' },
      { type: 'SAVE_START' },
      { type: 'UPLOAD_SUCCESS', imageUrl: 'https://old/beans/a.jpg' },
      { type: 'CREATE_FAILED', error: '保存失败' }
    );
    const removed = addBeanReducer(recognized, { type: 'REMOVE_IMAGE' });
    expect(removed.status).toBe('idle');
    expect(removed.previewUrl).toBeNull();
    expect(removed.preparedImage).toBeNull();
    expect(removed.uploadedImageUrl).toBeNull();
    expect(removed.recognition).toBeNull();
    expect(removed.warnings).toEqual([]);
    expect(removed.rawText).toBe('');
    expect(removed.pendingFields).toEqual([]);
    expect(removed.unrecognizedFields).toEqual([]);
    expect(removed.uploadError).toBeNull();
    expect(removed.createError).toBeNull();
    expect(removed.form.name).toBe('手填保留');
    expect(removed.dirtyFields).toContain('name');
    // 移除后按旧手动流程保存，不再上传
    const savedStart = addBeanReducer(removed, { type: 'SAVE_START' });
    expect(savedStart.status).toBe('creating');

    // 没有图片时 REMOVE_IMAGE 是 no-op
    expect(addBeanReducer(removed, { type: 'REMOVE_IMAGE' })).toBe(removed);
    // 识别中不可移除
    const selected = addBeanReducer(createInitialAddBeanState(), { type: 'SELECT_IMAGE' });
    expect(addBeanReducer(selected, { type: 'REMOVE_IMAGE' })).toBe(selected);
  });

  it('resets recognition and uploaded URL when selecting a new image, but keeps manual fields', () => {
    const recognized = apply(
      recognizedState(),
      { type: 'FIELD_CHANGE', field: 'name', value: '保留手填' },
      { type: 'SAVE_START' },
      { type: 'UPLOAD_SUCCESS', imageUrl: 'https://old/beans/a.jpg' },
      { type: 'CREATE_FAILED', error: 'err' }
    );
    expect(recognized.uploadedImageUrl).toBe('https://old/beans/a.jpg');

    const reselected = addBeanReducer(recognized, { type: 'SELECT_IMAGE' });
    expect(reselected.status).toBe('preparing');
    expect(reselected.uploadedImageUrl).toBeNull();
    expect(reselected.preparedImage).toBeNull();
    expect(reselected.previewUrl).toBeNull();
    expect(reselected.recognition).toBeNull();
    expect(reselected.pendingFields).toEqual([]);
    expect(reselected.unrecognizedFields).toEqual([]);
    expect(reselected.warnings).toEqual([]);
    expect(reselected.rawText).toBe('');
    expect(reselected.error).toBeNull();
    expect(reselected.form.name).toBe('保留手填');
    expect(reselected.dirtyFields).toContain('name');
  });

  it('ignores SELECT_IMAGE while busy or saved and SAVE_START in invalid states', () => {
    const selected = addBeanReducer(createInitialAddBeanState(), { type: 'SELECT_IMAGE' });
    expect(addBeanReducer(selected, { type: 'SELECT_IMAGE' })).toBe(selected);

    const saved = recognizedState();
    const uploading = addBeanReducer(saved, { type: 'SAVE_START' });
    expect(addBeanReducer(uploading, { type: 'SELECT_IMAGE' })).toBe(uploading);

    // SAVE_START 在准备/识别中无效
    expect(addBeanReducer(selected, { type: 'SAVE_START' })).toBe(selected);

    // UPLOAD/CREATE 事件在错误状态下无效
    expect(addBeanReducer(uploading, { type: 'CREATE_SUCCESS' })).toBe(uploading);
  });

  it('describeApiError prefers message then data.error then fallback', () => {
    expect(describeApiError(new Error('识图超时'))).toBe('识图超时');
    expect(describeApiError({ data: { error: '后端错误' } })).toBe('后端错误');
    expect(describeApiError(null, '兜底')).toBe('兜底');
    expect(describeApiError({}, '兜底')).toBe('兜底');
  });
});
