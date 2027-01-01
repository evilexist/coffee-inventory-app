import type { BeanRecognitionData, PreparedBeanImage } from '../types';
import {
  createInitialBeanForm,
  mergeRecognitionIntoForm,
  type BeanFormField,
  type BeanFormValues
} from './recognitionForm';

export type AddBeanStatus =
  | 'idle'
  | 'preparing'
  | 'recognizing'
  | 'recognized'
  | 'recognitionFailed'
  | 'uploading'
  | 'uploadFailed'
  | 'creating'
  | 'createFailed'
  | 'saved';

export interface AddBeanError {
  code: string;
  message: string;
}

export interface AddBeanState {
  status: AddBeanStatus;
  /** 每次选图/重试识别自增，用于丢弃过期响应 */
  requestId: number;
  form: BeanFormValues;
  dirtyFields: BeanFormField[];
  pendingFields: BeanFormField[];
  unrecognizedFields: BeanFormField[];
  previewUrl: string | null;
  preparedImage: PreparedBeanImage | null;
  recognition: BeanRecognitionData | null;
  warnings: string[];
  rawText: string;
  error: AddBeanError | null;
  uploadError: string | null;
  createError: string | null;
  uploadedImageUrl: string | null;
  saved: boolean;
}

export type AddBeanEvent =
  | { type: 'SELECT_IMAGE' }
  | { type: 'IMAGE_READY'; requestId: number; image: PreparedBeanImage }
  | { type: 'IMAGE_FAILED'; requestId: number; error: AddBeanError }
  | { type: 'CANCEL_RECOGNITION' }
  | { type: 'REMOVE_IMAGE' }
  | { type: 'RETRY_RECOGNITION' }
  | { type: 'RECOGNITION_SUCCESS'; requestId: number; data: BeanRecognitionData }
  | { type: 'RECOGNITION_FAILED'; requestId: number; error: AddBeanError }
  | { type: 'FIELD_CHANGE'; field: BeanFormField; value: string }
  | { type: 'SAVE_START' }
  | { type: 'UPLOAD_SUCCESS'; imageUrl: string }
  | { type: 'UPLOAD_FAILED'; error: string }
  | { type: 'CREATE_SUCCESS' }
  | { type: 'CREATE_FAILED'; error: string };

export function createInitialAddBeanState(): AddBeanState {
  return {
    status: 'idle',
    requestId: 0,
    form: createInitialBeanForm(),
    dirtyFields: [],
    pendingFields: [],
    unrecognizedFields: [],
    previewUrl: null,
    preparedImage: null,
    recognition: null,
    warnings: [],
    rawText: '',
    error: null,
    uploadError: null,
    createError: null,
    uploadedImageUrl: null,
    saved: false
  };
}

export function isAddBeanBusy(status: AddBeanStatus): boolean {
  return (
    status === 'preparing' ||
    status === 'recognizing' ||
    status === 'uploading' ||
    status === 'creating'
  );
}

export function canSelectBeanImage(status: AddBeanStatus): boolean {
  return !isAddBeanBusy(status) && status !== 'saved';
}

export function getFieldHint(
  state: Pick<AddBeanState, 'pendingFields' | 'unrecognizedFields'>,
  field: BeanFormField
): '待确认' | '未识别' | '' {
  if (state.pendingFields.includes(field)) return '待确认';
  if (state.unrecognizedFields.includes(field)) return '未识别';
  return '';
}

export function addBeanReducer(state: AddBeanState, event: AddBeanEvent): AddBeanState {
  switch (event.type) {
    case 'SELECT_IMAGE': {
      if (!canSelectBeanImage(state.status)) return state;
      return {
        ...state,
        status: 'preparing',
        requestId: state.requestId + 1,
        previewUrl: null,
        preparedImage: null,
        recognition: null,
        warnings: [],
        rawText: '',
        pendingFields: [],
        unrecognizedFields: [],
        error: null,
        uploadError: null,
        createError: null,
        uploadedImageUrl: null,
        saved: false
      };
    }

    case 'IMAGE_READY': {
      if (event.requestId !== state.requestId || state.status !== 'preparing') return state;
      return {
        ...state,
        status: 'recognizing',
        preparedImage: event.image,
        previewUrl: event.image.previewUrl,
        error: null
      };
    }

    case 'IMAGE_FAILED': {
      if (event.requestId !== state.requestId || state.status !== 'preparing') return state;
      return {
        ...state,
        status: 'idle',
        previewUrl: null,
        preparedImage: null,
        error: event.error
      };
    }

    case 'CANCEL_RECOGNITION': {
      if (state.status !== 'preparing' && state.status !== 'recognizing') return state;
      return {
        ...state,
        // 自增 requestId 使在途的准备/识别响应全部失效
        requestId: state.requestId + 1,
        status: 'idle',
        error: null
      };
    }

    case 'REMOVE_IMAGE': {
      // 识别/保存进行中不可移除（先取消或等待结果）；已保存后不可移除
      if (isAddBeanBusy(state.status) || state.status === 'saved') return state;
      if (!state.preparedImage && !state.previewUrl && !state.uploadedImageUrl) return state;
      return {
        ...state,
        status: 'idle',
        requestId: state.requestId + 1,
        previewUrl: null,
        preparedImage: null,
        recognition: null,
        warnings: [],
        rawText: '',
        pendingFields: [],
        unrecognizedFields: [],
        error: null,
        uploadError: null,
        createError: null,
        uploadedImageUrl: null
      };
    }

    case 'RETRY_RECOGNITION': {
      const retryable =
        state.status === 'recognitionFailed' ||
        (state.status === 'idle' && Boolean(state.preparedImage));
      if (!retryable || !state.preparedImage) return state;
      return {
        ...state,
        status: 'recognizing',
        requestId: state.requestId + 1,
        error: null
      };
    }

    case 'RECOGNITION_SUCCESS': {
      if (event.requestId !== state.requestId || state.status !== 'recognizing') return state;
      const merged = mergeRecognitionIntoForm(state.form, state.dirtyFields, event.data);
      return {
        ...state,
        status: 'recognized',
        form: merged.form,
        pendingFields: merged.pendingFields,
        unrecognizedFields: merged.unrecognizedFields,
        recognition: event.data,
        warnings: Array.isArray(event.data?.warnings) ? event.data.warnings.slice() : [],
        rawText: typeof event.data?.rawText === 'string' ? event.data.rawText : '',
        error: null
      };
    }

    case 'RECOGNITION_FAILED': {
      if (event.requestId !== state.requestId || state.status !== 'recognizing') return state;
      return {
        ...state,
        status: 'recognitionFailed',
        error: event.error
      };
    }

    case 'FIELD_CHANGE': {
      if (!(event.field in state.form)) return state;
      const value = typeof event.value === 'string' ? event.value : String(event.value ?? '');
      const dirtyFields = state.dirtyFields.includes(event.field)
        ? state.dirtyFields
        : [...state.dirtyFields, event.field];
      const removeMarkers = new Set<BeanFormField>([event.field]);
      if (event.field === 'process') removeMarkers.add('processCustom');
      return {
        ...state,
        form: { ...state.form, [event.field]: value },
        dirtyFields,
        pendingFields: state.pendingFields.filter(field => !removeMarkers.has(field)),
        unrecognizedFields: state.unrecognizedFields.filter(field => !removeMarkers.has(field))
      };
    }

    case 'SAVE_START': {
      const allowed: AddBeanStatus[] = [
        'idle',
        'recognized',
        'recognitionFailed',
        'uploadFailed',
        'createFailed'
      ];
      if (!allowed.includes(state.status)) return state;
      const needUpload = Boolean(state.preparedImage) && !state.uploadedImageUrl;
      return {
        ...state,
        status: needUpload ? 'uploading' : 'creating',
        uploadError: null,
        createError: null
      };
    }

    case 'UPLOAD_SUCCESS': {
      if (state.status !== 'uploading') return state;
      return {
        ...state,
        status: 'creating',
        uploadedImageUrl: event.imageUrl,
        uploadError: null
      };
    }

    case 'UPLOAD_FAILED': {
      if (state.status !== 'uploading') return state;
      return {
        ...state,
        status: 'uploadFailed',
        uploadError: event.error
      };
    }

    case 'CREATE_SUCCESS': {
      if (state.status !== 'creating') return state;
      return {
        ...state,
        status: 'saved',
        saved: true,
        createError: null
      };
    }

    case 'CREATE_FAILED': {
      if (state.status !== 'creating') return state;
      // 保留 uploadedImageUrl，重试保存时复用，不重复上传
      return {
        ...state,
        status: 'createFailed',
        createError: event.error
      };
    }

    default:
      return state;
  }
}

/** 从各种错误对象中提取给用户看的提示文案 */
export function describeApiError(error: any, fallback = '操作失败，请重试'): string {
  if (!error) return fallback;
  const message = typeof error.message === 'string' ? error.message.trim() : '';
  if (message) return message;
  if (typeof error.data?.error === 'string' && error.data.error.trim()) {
    return error.data.error.trim();
  }
  return fallback;
}
