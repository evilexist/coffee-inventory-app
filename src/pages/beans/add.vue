<template>
  <view class="page">
    <view class="page-inner">
      <!-- #ifdef H5 -->
      <text class="section-title">📷 拍豆袋识别（可选）</text>
      <view class="capture-card">
        <view v-if="quotaSummary" class="capture-quota" aria-live="polite">
          <text class="capture-quota-text">{{ quotaSummary }}</text>
          <text v-if="quotaError" class="capture-quota-retry" @click="refreshQuota">重试</text>
        </view>
        <view v-if="!state.previewUrl && state.status !== 'preparing'" class="capture-empty">
          <button
            class="btn btn-primary capture-btn"
            :disabled="!canPick"
            @click="pickImage"
            aria-label="拍豆袋或选择图片"
          >
            拍豆袋 / 选图
          </button>
          <text class="capture-hint">识别结果仅作填写参考，保存前请人工确认；识别失败不影响手动录入。</text>
        </view>

        <view v-else class="capture-preview">
          <image v-if="state.previewUrl" class="preview-image" :src="state.previewUrl" mode="aspectFit" />
          <view v-if="state.status === 'preparing' || state.status === 'recognizing'" class="capture-status">
            <text class="capture-status-text">{{ state.status === 'preparing' ? '图片处理中…' : '正在识别豆袋…' }}</text>
            <button class="btn btn-secondary capture-small-btn" @click="cancelRecognition">取消识别</button>
          </view>
          <view v-else class="capture-actions">
            <button
              class="btn btn-secondary capture-small-btn"
              :disabled="!canPick"
              @click="pickImage"
            >
              重新拍/选
            </button>
            <button
              v-if="state.status === 'recognitionFailed' || (state.status === 'idle' && state.preparedImage)"
              class="btn btn-secondary capture-small-btn"
              @click="retryRecognition"
            >
              重新识别
            </button>
            <button
              class="btn btn-secondary capture-small-btn"
              :disabled="isBusy || state.status === 'saved'"
              @click="removeImage"
            >
              移除图片
            </button>
          </view>
        </view>

        <text v-if="state.status === 'recognitionFailed'" class="capture-failure-hint">
          识别失败不影响手动录入，可继续填写表单或重新识别。
        </text>
        <text v-if="state.error" class="field-error" role="alert">{{ state.error.message }}</text>

        <view
          v-if="(state.status === 'recognized' || state.status === 'recognitionFailed') && (state.warnings.length || state.rawText)"
          class="recognition-details"
        >
          <view class="details-toggle" @click="showDetails = !showDetails">
            <text>{{ showDetails ? '收起识别详情' : '查看识别详情' }}</text>
            <text v-if="state.warnings.length" class="warn-count">提醒 {{ state.warnings.length }} 条</text>
          </view>
          <view v-if="showDetails" class="details-body">
            <view v-if="state.warnings.length" class="details-section">
              <text class="details-label">提醒</text>
              <text v-for="(warn, idx) in state.warnings" :key="idx" class="warning-item">· {{ warn }}</text>
            </view>
            <view v-if="state.rawText" class="details-section">
              <text class="details-label">包装原文</text>
              <text class="raw-text">{{ state.rawText }}</text>
            </view>
          </view>
        </view>
      </view>
      <!-- #endif -->
      <!-- #ifndef H5 -->
      <view class="capture-placeholder">拍豆袋识别暂仅支持 H5</view>
      <!-- #endif -->

      <text class="section-title">📋 基础信息</text>
      <view class="form-group" @click="focusName = true">
        <view class="label-line">
          <text class="label">咖啡豆名称</text>
          <text v-if="hintOf('name')" class="field-badge" :class="badgeClass('name')">{{ hintOf('name') }}</text>
        </view>
        <input
          class="input"
          :value="state.form.name"
          :focus="focusName"
          placeholder="例如：耶加雪菲"
          aria-label="咖啡豆名称"
          @input="onFieldInput('name', $event)"
          @blur="focusName = false"
        />
        <text v-if="errors.name" class="field-error" role="alert">{{ errors.name }}</text>
      </view>

      <view class="form-group" @click="focusBrandRoaster = true">
        <view class="label-line">
          <text class="label">品牌/烘焙者</text>
          <text v-if="hintOf('brandRoaster')" class="field-badge" :class="badgeClass('brandRoaster')">{{ hintOf('brandRoaster') }}</text>
        </view>
        <input
          class="input"
          :value="state.form.brandRoaster"
          :focus="focusBrandRoaster"
          placeholder="例如：Seesaw"
          aria-label="品牌/烘焙者"
          @input="onFieldInput('brandRoaster', $event)"
          @blur="focusBrandRoaster = false"
        />
      </view>

      <view class="form-group" @click="focusOriginCountry = true">
        <view class="label-line">
          <text class="label">产地国</text>
          <text v-if="hintOf('originCountry')" class="field-badge" :class="badgeClass('originCountry')">{{ hintOf('originCountry') }}</text>
        </view>
        <input
          class="input"
          :value="state.form.originCountry"
          :focus="focusOriginCountry"
          placeholder="例如：埃塞俄比亚"
          aria-label="产地国"
          @input="onFieldInput('originCountry', $event)"
          @blur="focusOriginCountry = false"
        />
      </view>

      <view class="form-group" @click="focusOriginRegion = true">
        <view class="label-line">
          <text class="label">产区</text>
          <text v-if="hintOf('originRegion')" class="field-badge" :class="badgeClass('originRegion')">{{ hintOf('originRegion') }}</text>
        </view>
        <input
          class="input"
          :value="state.form.originRegion"
          :focus="focusOriginRegion"
          placeholder="例如：耶加雪菲"
          aria-label="产区"
          @input="onFieldInput('originRegion', $event)"
          @blur="focusOriginRegion = false"
        />
      </view>

      <view class="form-group" @click="focusProducer = true">
        <view class="label-line">
          <text class="label">庄园/生产者/处理商</text>
          <text v-if="hintOf('producer')" class="field-badge" :class="badgeClass('producer')">{{ hintOf('producer') }}</text>
        </view>
        <input
          class="input"
          :value="state.form.producer"
          :focus="focusProducer"
          placeholder="例如：Gedeo Zone Cooperative"
          aria-label="庄园/生产者/处理商"
          @input="onFieldInput('producer', $event)"
          @blur="focusProducer = false"
        />
      </view>

      <view class="form-group" @click="focusAltitude = true">
        <view class="label-line">
          <text class="label">种植海拔</text>
          <text v-if="hintOf('altitude')" class="field-badge" :class="badgeClass('altitude')">{{ hintOf('altitude') }}</text>
        </view>
        <input
          class="input"
          :value="state.form.altitude"
          :focus="focusAltitude"
          placeholder="例如：1800-2000m"
          aria-label="种植海拔"
          @input="onFieldInput('altitude', $event)"
          @blur="focusAltitude = false"
        />
      </view>

      <view class="form-group" @click="focusVariety = true">
        <view class="label-line">
          <text class="label">豆种</text>
          <text v-if="hintOf('variety')" class="field-badge" :class="badgeClass('variety')">{{ hintOf('variety') }}</text>
        </view>
        <input
          class="input"
          :value="state.form.variety"
          :focus="focusVariety"
          placeholder="例如：Heirloom"
          aria-label="豆种"
          @input="onFieldInput('variety', $event)"
          @blur="focusVariety = false"
        />
      </view>

      <view class="form-group">
        <view class="label-line">
          <text class="label">烘焙程度</text>
          <text v-if="hintOf('roastLevel')" class="field-badge" :class="badgeClass('roastLevel')">{{ hintOf('roastLevel') }}</text>
        </view>
        <view class="picker-container" aria-label="烘焙程度选择">
          <picker @change="onRoastChange" :value="roastIndex" :range="roastLevels">
            <view class="picker">
              {{ roastLevels[roastIndex] }}
            </view>
          </picker>
        </view>
      </view>

      <view class="form-group" @click="focusAgtron = true">
        <view class="label-line">
          <text class="label">烘焙色值 Agtron</text>
          <text v-if="hintOf('agtron')" class="field-badge" :class="badgeClass('agtron')">{{ hintOf('agtron') }}</text>
        </view>
        <view class="input-with-suffix">
          <input
            class="input"
            type="number"
            :value="state.form.agtron"
            :focus="focusAgtron"
            placeholder="例如：85（0-100，数值越小烘焙度越深）"
            aria-label="烘焙色值 Agtron（0-100）"
            @input="onFieldInput('agtron', $event)"
            @blur="focusAgtron = false"
          />
          <text class="suffix"></text>
        </view>
      </view>

      <view class="form-group" @click="onProcessGroupClick">
        <view class="label-line">
          <text class="label">处理方式</text>
          <text v-if="hintOf('process')" class="field-badge" :class="badgeClass('process')">{{ hintOf('process') }}</text>
        </view>
        <view class="picker-container" aria-label="处理方式选择">
          <picker @change="onProcessChange" :value="processIndex" :range="processOptions">
            <view class="picker">
              {{ processOptions[processIndex] }}
            </view>
          </picker>
        </view>
        <template v-if="state.form.process === '其他'">
          <text
            v-if="hintOf('processCustom')"
            class="field-badge custom-badge"
            :class="badgeClass('processCustom')"
          >自定义：{{ hintOf('processCustom') }}</text>
          <input
            class="input mt-10"
            :value="state.form.processCustom"
            :focus="focusProcess"
            placeholder="请输入处理方式"
            aria-label="自定义处理方式"
            @input="onFieldInput('processCustom', $event)"
            @blur="focusProcess = false"
          />
        </template>
        <text v-if="errors.process" class="field-error" role="alert">{{ errors.process }}</text>
      </view>

      <text class="section-title" style="margin-top: 6px">📦 批次信息</text>

      <view class="form-group">
        <view class="label-line">
          <text class="label">烘焙日期</text>
          <text v-if="hintOf('roastDate')" class="field-badge" :class="badgeClass('roastDate')">{{ hintOf('roastDate') }}</text>
        </view>
        <view class="picker-container" aria-label="烘焙日期选择">
          <picker mode="date" :value="state.form.roastDate" @change="onRoastDateChange">
            <view class="picker">
              {{ state.form.roastDate || '请选择烘焙日期' }}
            </view>
          </picker>
        </view>
        <text v-if="errors.roastDate" class="field-error" role="alert">{{ errors.roastDate }}</text>
      </view>

      <view class="form-group" @click="focusPrice = true">
        <text class="label">参考价格</text>
        <view class="input-with-suffix">
          <input
            class="input"
            type="number"
            :value="state.form.referencePrice"
            :focus="focusPrice"
            placeholder="例如：98"
            aria-label="参考价格（元）"
            @input="onFieldInput('referencePrice', $event)"
            @blur="focusPrice = false"
          />
          <text class="suffix">元</text>
        </view>
        <text v-if="errors.referencePrice" class="field-error" role="alert">{{ errors.referencePrice }}</text>
      </view>

      <view class="form-group" @click="focusStock = true">
        <view class="label-line">
          <text class="label">初始重量</text>
          <text v-if="hintOf('stock')" class="field-badge" :class="badgeClass('stock')">{{ hintOf('stock') }}</text>
        </view>
        <view class="input-with-suffix">
          <input
            class="input"
            type="number"
            :value="state.form.stock"
            :focus="focusStock"
            placeholder="例如：250"
            aria-label="初始重量（克）"
            @input="onFieldInput('stock', $event)"
            @blur="focusStock = false"
          />
          <text class="suffix">g</text>
        </view>
        <text v-if="errors.stock" class="field-error" role="alert">{{ errors.stock }}</text>
      </view>

      <view class="form-group" @click="focusFlavorNotes = true">
        <view class="label-line">
          <text class="label">风味描述</text>
          <text v-if="hintOf('flavorNotes')" class="field-badge" :class="badgeClass('flavorNotes')">{{ hintOf('flavorNotes') }}</text>
        </view>
        <textarea
          class="textarea"
          :value="state.form.flavorNotes"
          :focus="focusFlavorNotes"
          placeholder="例如：茉莉花香、柑橘、白桃、蜂蜜"
          aria-label="风味描述"
          @input="onFieldInput('flavorNotes', $event)"
          @blur="focusFlavorNotes = false"
        />
      </view>

      <view class="form-group" @click="focusDesc = true">
        <view class="label-line">
          <text class="label">备注</text>
          <text v-if="hintOf('description')" class="field-badge" :class="badgeClass('description')">{{ hintOf('description') }}</text>
        </view>
        <textarea
          class="textarea"
          :value="state.form.description"
          :focus="focusDesc"
          placeholder="其他补充信息..."
          aria-label="备注"
          @input="onFieldInput('description', $event)"
          @blur="focusDesc = false"
        />
      </view>

      <view v-if="state.uploadError" class="save-error" role="alert">
        <text class="save-error-text">图片上传失败：{{ state.uploadError }}。表单内容已保留，请点击重试保存。</text>
      </view>
      <view v-if="state.createError" class="save-error" role="alert">
        <text class="save-error-text">保存失败：{{ state.createError }}{{ state.uploadedImageUrl ? '（图片已上传，重试保存不会重复上传）' : '' }}</text>
      </view>

      <button class="btn btn-primary save-btn" :disabled="isSaveDisabled" @click="save" aria-label="保存咖啡豆">
        {{ saveButtonText }}
      </button>
    </view>
  </view>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue';
import { storage } from '../../utils/storage';
import { api } from '../../utils/api';
import { CoffeeBean } from '../../types';
import { generateBeanId } from '../../utils/common';
import { prepareBeanImage } from '../../utils/image';
import {
  addBeanReducer,
  canSelectBeanImage,
  createInitialAddBeanState,
  describeApiError,
  getFieldHint,
  isAddBeanBusy,
  type AddBeanEvent
} from '../../utils/addBeanMachine';
import {
  PROCESS_OPTIONS,
  ROAST_LEVELS,
  type BeanFormField
} from '../../utils/recognitionForm';
import type { BeanRecognitionQuota } from '../../types';

const roastLevels = [...ROAST_LEVELS];
const processOptions = [...PROCESS_OPTIONS];

const state = ref(createInitialAddBeanState());
const showDetails = ref(false);
let recognitionController: AbortController | null = null;

const quota = ref<BeanRecognitionQuota | null>(null);
const quotaLoading = ref(false);
const quotaError = ref('');
let quotaController: AbortController | null = null;

const refreshQuota = async () => {
  quotaController?.abort();
  const controller = new AbortController();
  quotaController = controller;
  quotaLoading.value = true;
  quotaError.value = '';
  try {
    const result = await api.getRecognitionQuota({ signal: controller.signal });
    if (controller.signal.aborted) return;
    if (result?.quota) quota.value = result.quota;
  } catch (error: any) {
    if (controller.signal.aborted || error?.code === 'REQUEST_CANCELLED') return;
    quotaError.value = '额度获取失败';
  } finally {
    if (quotaController === controller) {
      quotaController = null;
      quotaLoading.value = false;
    }
  }
};

const quotaSummary = computed(() => {
  if (quota.value) {
    const { remaining, dailyLimit } = quota.value;
    if (remaining <= 0) {
      return `今日额度已用完（每用户每日 ${dailyLimit} 次，识图与图片上传共用）`;
    }
    return `今日剩余 ${remaining} 次（每用户每日 ${dailyLimit} 次，识图与图片上传共用）`;
  }
  if (quotaLoading.value) return '今日额度加载中…';
  if (quotaError.value) return '今日额度获取失败';
  return '';
});

const focusName = ref(false);
const focusBrandRoaster = ref(false);
const focusOriginCountry = ref(false);
const focusOriginRegion = ref(false);
const focusProducer = ref(false);
const focusAltitude = ref(false);
const focusVariety = ref(false);
const focusAgtron = ref(false);
const focusProcess = ref(false);
const focusStock = ref(false);
const focusPrice = ref(false);
const focusFlavorNotes = ref(false);
const focusDesc = ref(false);

const errors = reactive({
  name: '',
  process: '',
  roastDate: '',
  referencePrice: '',
  stock: ''
});

const dispatch = (event: AddBeanEvent) => {
  state.value = addBeanReducer(state.value, event);
};

const roastIndex = computed(() => {
  const idx = roastLevels.indexOf(state.value.form.roastLevel);
  return idx >= 0 ? idx : 3;
});

const processIndex = computed(() => {
  const idx = processOptions.indexOf(state.value.form.process);
  return idx >= 0 ? idx : 0;
});

const isBusy = computed(() => isAddBeanBusy(state.value.status));
const canPick = computed(() => canSelectBeanImage(state.value.status));
const isSaveDisabled = computed(() => isBusy.value || state.value.status === 'saved');
const saveButtonText = computed(() => {
  switch (state.value.status) {
    case 'uploading':
      return '上传图片中…';
    case 'creating':
      return '保存中…';
    case 'saved':
      return '保存成功';
    case 'uploadFailed':
    case 'createFailed':
      return '重试保存';
    default:
      return '保存';
  }
});

const hintOf = (field: BeanFormField) => getFieldHint(state.value, field);
const badgeClass = (field: BeanFormField) =>
  hintOf(field) === '待确认' ? 'field-badge-pending' : 'field-badge-missing';

const clearFieldError = (field: BeanFormField) => {
  if (field === 'name') errors.name = '';
  else if (field === 'stock') errors.stock = '';
  else if (field === 'roastDate') errors.roastDate = '';
  else if (field === 'referencePrice') errors.referencePrice = '';
  else if (field === 'process' || field === 'processCustom') errors.process = '';
};

const onFieldInput = (field: BeanFormField, event: any) => {
  const value = event?.detail?.value ?? event?.target?.value ?? '';
  dispatch({ type: 'FIELD_CHANGE', field, value: String(value ?? '') });
  clearFieldError(field);
};

const onRoastChange = (e: any) => {
  const idx = Number(e?.detail?.value ?? 0);
  const value = roastLevels[idx] || roastLevels[3];
  dispatch({ type: 'FIELD_CHANGE', field: 'roastLevel', value });
};

const onProcessChange = (e: any) => {
  const idx = Number(e?.detail?.value ?? 0);
  const value = processOptions[idx] || processOptions[0];
  dispatch({ type: 'FIELD_CHANGE', field: 'process', value });
  errors.process = '';
};

const onProcessGroupClick = () => {
  if (state.value.form.process === '其他') focusProcess.value = true;
};

const onRoastDateChange = (e: any) => {
  const value = String(e?.detail?.value ?? '');
  dispatch({ type: 'FIELD_CHANGE', field: 'roastDate', value });
  errors.roastDate = '';
};

async function extractChosenFile(res: any): Promise<{ blob: Blob; name: string; type: string } | null> {
  const tempFile = res?.tempFiles?.[0];
  const rawFile = tempFile?.file;
  if (rawFile && typeof rawFile.arrayBuffer === 'function') {
    return {
      blob: rawFile as Blob,
      name: tempFile?.name || rawFile.name || '',
      type: tempFile?.type || rawFile.type || ''
    };
  }
  const path = res?.tempFilePaths?.[0] || tempFile?.path;
  if (typeof path === 'string' && path) {
    const response = await fetch(path);
    const blob = await response.blob();
    return {
      blob,
      name: tempFile?.name || '',
      type: tempFile?.type || blob.type || ''
    };
  }
  return null;
}

const startRecognition = async (requestId: number) => {
  const image = state.value.preparedImage;
  if (!image) return;
  recognitionController?.abort();
  const controller = new AbortController();
  recognitionController = controller;
  try {
    const result = await api.recognizeBean(
      { imageBase64: image.base64, imageMimeType: image.mimeType },
      { signal: controller.signal }
    );
    if (controller.signal.aborted || state.value.requestId !== requestId) return;
    dispatch({ type: 'RECOGNITION_SUCCESS', requestId, data: result.data });
  } catch (error: any) {
    if (controller.signal.aborted || error?.code === 'REQUEST_CANCELLED') return;
    if (state.value.requestId !== requestId) return;
    const message = describeApiError(error, '识别失败，请重试或手动填写');
    const code = error?.code || 'RECOGNITION_FAILED';
    dispatch({ type: 'RECOGNITION_FAILED', requestId, error: { code, message } });
    if (error?.status !== 401) {
      uni.showToast({ title: message, icon: 'none' });
    }
  } finally {
    if (recognitionController === controller) recognitionController = null;
    // 识别无论成功或失败（后端先占额度再调模型）都刷新剩余额度
    if (!controller.signal.aborted) {
      void refreshQuota();
    }
  }
};

const handleImageSelected = async (selected: { blob: Blob; name: string; type: string }) => {
  dispatch({ type: 'SELECT_IMAGE' });
  const requestId = state.value.requestId;
  showDetails.value = false;
  try {
    const prepared = await prepareBeanImage(selected.blob, {
      name: selected.name,
      type: selected.type
    });
    if (state.value.requestId !== requestId || state.value.status !== 'preparing') return;
    dispatch({ type: 'IMAGE_READY', requestId, image: prepared });
    if (state.value.status === 'recognizing') {
      await startRecognition(requestId);
    }
  } catch (error: any) {
    if (state.value.requestId !== requestId || state.value.status !== 'preparing') return;
    const message = describeApiError(error, '图片处理失败，请更换图片重试');
    dispatch({
      type: 'IMAGE_FAILED',
      requestId,
      error: { code: error?.code || 'IMAGE_PROCESS_FAILED', message }
    });
    uni.showToast({ title: message, icon: 'none' });
  }
};

const pickImage = () => {
  if (!canPick.value) return;
  (uni as any).chooseImage({
    count: 1,
    sizeType: ['original'],
    sourceType: ['camera', 'album'],
    success: async (res: any) => {
      try {
        const selected = await extractChosenFile(res);
        if (!selected) {
          uni.showToast({ title: '未获取到图片，请重试', icon: 'none' });
          return;
        }
        await handleImageSelected(selected);
      } catch (error) {
        console.error('读取图片失败:', error);
        uni.showToast({ title: '读取图片失败，请重试', icon: 'none' });
      }
    },
    fail: (error: any) => {
      const msg = String(error?.errMsg || '');
      if (!/cancel/i.test(msg)) {
        uni.showToast({ title: '选择图片失败，请重试', icon: 'none' });
      }
    }
  });
};

const cancelRecognition = () => {
  if (state.value.status !== 'preparing' && state.value.status !== 'recognizing') return;
  recognitionController?.abort();
  recognitionController = null;
  dispatch({ type: 'CANCEL_RECOGNITION' });
};

const removeImage = () => {
  recognitionController?.abort();
  recognitionController = null;
  showDetails.value = false;
  dispatch({ type: 'REMOVE_IMAGE' });
};

const retryRecognition = async () => {
  const retryable =
    state.value.status === 'recognitionFailed' ||
    (state.value.status === 'idle' && Boolean(state.value.preparedImage));
  if (!retryable || !state.value.preparedImage) return;
  dispatch({ type: 'RETRY_RECOGNITION' });
  const requestId = state.value.requestId;
  showDetails.value = false;
  if (state.value.status === 'recognizing') {
    await startRecognition(requestId);
  }
};

const validateForm = (): boolean => {
  const form = state.value.form;
  errors.name = '';
  errors.process = '';
  errors.roastDate = '';
  errors.referencePrice = '';
  errors.stock = '';

  if (!form.name.trim()) {
    errors.name = '咖啡豆名称不能为空';
    uni.showToast({ title: '请完善必填信息', icon: 'none' });
    return false;
  }

  const isOther = form.process === '其他';
  const finalProcess = isOther ? form.processCustom.trim() : form.process.trim();
  if (!finalProcess) {
    errors.process = isOther ? '请输入处理方式' : '请选择处理方式';
    uni.showToast({ title: '请完善必填信息', icon: 'none' });
    return false;
  }

  const roastDate = form.roastDate.trim();
  const stockRaw = String(form.stock ?? '').trim();
  const stockProvided = stockRaw !== '';
  const roastDateProvided = roastDate !== '';

  if (stockProvided && !roastDateProvided) {
    errors.roastDate = '请填写烘焙日期（与重量关联）';
    uni.showToast({ title: '请完善批次信息', icon: 'none' });
    return false;
  }

  if (roastDateProvided && !stockProvided) {
    errors.stock = '请填写重量（与烘焙日期关联）';
    uni.showToast({ title: '请完善批次信息', icon: 'none' });
    return false;
  }

  const stockNum = stockProvided ? Math.round(Number(stockRaw)) : 0;
  if (stockProvided && (!Number.isFinite(stockNum) || stockNum < 0)) {
    errors.stock = '重量需为不小于0的数字';
    uni.showToast({ title: '请检查数字输入', icon: 'none' });
    return false;
  }

  const priceRaw = String(form.referencePrice ?? '').trim();
  const priceProvided = priceRaw !== '';
  const priceNum = priceProvided ? Number(priceRaw) : undefined;
  if (priceProvided && (!Number.isFinite(priceNum) || (priceNum as number) < 0)) {
    errors.referencePrice = '参考价格需为不小于0的数字';
    uni.showToast({ title: '请检查数字输入', icon: 'none' });
    return false;
  }

  const agtronRaw = String(form.agtron ?? '').trim();
  const agtronProvided = agtronRaw !== '';
  const agtronNum = agtronProvided ? Number(agtronRaw) : undefined;
  if (agtronProvided && agtronNum !== undefined) {
    if (!Number.isFinite(agtronNum) || agtronNum < 0 || agtronNum > 100) {
      uni.showToast({ title: 'Agtron值请在0-100之间', icon: 'none' });
      return false;
    }
  }

  return true;
};

const buildBean = (): CoffeeBean => {
  const form = state.value.form;
  const finalProcess = form.process === '其他' ? form.processCustom.trim() : form.process.trim();
  const stockRaw = String(form.stock ?? '').trim();
  const stockNum = stockRaw !== '' ? Math.round(Number(stockRaw)) : 0;
  const priceRaw = String(form.referencePrice ?? '').trim();
  const priceNum = priceRaw !== '' ? Number(priceRaw) : undefined;
  const agtronRaw = String(form.agtron ?? '').trim();
  const agtronNum = agtronRaw !== '' ? Number(agtronRaw) : undefined;
  const roastLevel = roastLevels.includes(form.roastLevel)
    ? form.roastLevel
    : roastLevels[roastIndex.value];

  return {
    id: generateBeanId(),
    name: form.name.trim(),
    originCountry: form.originCountry.trim(),
    originRegion: form.originRegion.trim(),
    origin: [form.originCountry.trim(), form.originRegion.trim()].filter(Boolean).join('·'),
    brandRoaster: form.brandRoaster.trim(),
    producer: form.producer.trim(),
    altitude: form.altitude.trim(),
    variety: form.variety.trim(),
    flavorNotes: form.flavorNotes.trim(),
    roastLevel,
    agtron: agtronNum as number | undefined,
    process: finalProcess,
    roastDate: form.roastDate.trim(),
    referencePrice: priceNum as number | undefined,
    stock: stockNum,
    description: form.description.trim()
  };
};

const createBeanWithImage = async (baseBean: CoffeeBean, imageUrl?: string) => {
  try {
    const beanToSave: CoffeeBean = imageUrl ? { ...baseBean, imageUrl } : baseBean;
    await storage.createBean(beanToSave);
    dispatch({ type: 'CREATE_SUCCESS' });
    uni.showToast({ title: '保存成功' });
    setTimeout(() => {
      uni.navigateBack();
    }, 1500);
  } catch (error: any) {
    const message = describeApiError(error, '保存失败，请重试');
    dispatch({ type: 'CREATE_FAILED', error: message });
    uni.showToast({ title: message, icon: 'none' });
  }
};

const uploadImageThenCreate = async (baseBean: CoffeeBean) => {
  const image = state.value.preparedImage;
  if (!image) {
    await createBeanWithImage(baseBean, state.value.uploadedImageUrl || undefined);
    return;
  }
  try {
    const uploaded = await api.uploadBeanImage({
      imageBase64: image.base64,
      imageMimeType: image.mimeType
    });
    dispatch({ type: 'UPLOAD_SUCCESS', imageUrl: uploaded.imageUrl });
    await createBeanWithImage(baseBean, uploaded.imageUrl);
  } catch (error: any) {
    const message = describeApiError(error, '图片上传失败，请重试保存');
    dispatch({ type: 'UPLOAD_FAILED', error: message });
    uni.showToast({ title: message, icon: 'none' });
  } finally {
    // 图片上传与识图共用每日额度，上传结束后刷新剩余次数
    void refreshQuota();
  }
};

const save = async () => {
  if (isSaveDisabled.value) return;
  if (!validateForm()) return;
  const beanSnapshot = buildBean();
  dispatch({ type: 'SAVE_START' });
  if (state.value.status === 'uploading') {
    await uploadImageThenCreate(beanSnapshot);
  } else if (state.value.status === 'creating') {
    await createBeanWithImage(beanSnapshot, state.value.uploadedImageUrl || undefined);
  }
};

onMounted(() => {
  // #ifdef H5
  void refreshQuota();
  // #endif
});

onUnmounted(() => {
  recognitionController?.abort();
  recognitionController = null;
  quotaController?.abort();
  quotaController = null;
});
</script>

<style scoped>
.section-title {
  display: block;
  margin: var(--space-lg) 0 var(--space-md);
  font-size: var(--font-size-sm);
  color: var(--text-subtle);
  letter-spacing: 0.8px;
  font-weight: 600;
  text-transform: uppercase;
}

.capture-card {
  background: var(--card);
  border: 1.5px solid var(--border);
  border-radius: var(--radius-md);
  padding: var(--space-md);
  margin-bottom: var(--space-xl);
}

.capture-quota {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
  margin-bottom: var(--space-md);
  padding: 8px 12px;
  border-radius: var(--radius-md);
  background: var(--bg);
}

.capture-quota-text {
  flex: 1;
  font-size: var(--font-size-sm);
  color: var(--text-subtle);
  line-height: 1.5;
}

.capture-quota-retry {
  font-size: var(--font-size-sm);
  color: var(--primary);
  flex-shrink: 0;
  cursor: pointer;
}

.capture-empty {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
}

.capture-btn {
  width: 100%;
  height: 48px;
  font-size: var(--font-size-md);
  font-weight: 600;
}

.capture-hint {
  font-size: var(--font-size-sm);
  color: var(--text-subtle);
  line-height: 1.5;
}

.capture-preview {
  display: flex;
  flex-direction: column;
  gap: var(--space-md);
}

.preview-image {
  width: 100%;
  height: 220px;
  border-radius: var(--radius-md);
  background: var(--bg);
}

.capture-status,
.capture-actions {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
}

.capture-status-text {
  flex: 1;
  font-size: var(--font-size-md);
  color: var(--text);
}

.capture-small-btn {
  margin: 0;
  height: 38px;
  line-height: 38px;
  padding: 0 var(--space-md);
  font-size: var(--font-size-sm);
}

.capture-failure-hint {
  display: block;
  margin-top: var(--space-sm);
  font-size: var(--font-size-sm);
  color: var(--text-subtle);
}

.recognition-details {
  margin-top: var(--space-md);
  border-top: 1px solid var(--border);
  padding-top: var(--space-md);
}

.details-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--font-size-sm);
  color: var(--primary);
  cursor: pointer;
}

.warn-count {
  color: var(--danger);
  font-size: var(--font-size-sm);
}

.details-body {
  margin-top: var(--space-sm);
}

.details-section {
  margin-top: var(--space-sm);
}

.details-label {
  display: block;
  font-size: var(--font-size-sm);
  color: var(--text-subtle);
  font-weight: 600;
  margin-bottom: 4px;
}

.warning-item {
  display: block;
  font-size: var(--font-size-sm);
  color: var(--text);
  line-height: 1.5;
}

.raw-text {
  display: block;
  font-size: var(--font-size-sm);
  color: var(--text-subtle);
  white-space: pre-wrap;
  line-height: 1.5;
  word-break: break-all;
}

.capture-placeholder {
  margin: var(--space-lg) 0;
  padding: var(--space-md);
  border-radius: var(--radius-md);
  background: var(--bg);
  color: var(--text-subtle);
  font-size: var(--font-size-sm);
}

.form-group {
  margin-bottom: var(--space-xl);
}

.label-line {
  display: flex;
  align-items: center;
  margin-bottom: var(--space-sm);
}

.label-line .label {
  margin-bottom: 0;
}

.label {
  display: block;
  margin-bottom: var(--space-sm);
  font-size: var(--font-size-md);
  color: var(--text);
  font-weight: 600;
}

.field-badge {
  display: inline-block;
  margin-left: var(--space-sm);
  padding: 1px 8px;
  border-radius: 999px;
  font-size: var(--font-size-sm);
  font-weight: 600;
  line-height: 1.6;
}

.field-badge-pending {
  color: #b45309;
  background: rgba(180, 83, 9, 0.12);
}

.field-badge-missing {
  color: var(--text-subtle);
  background: var(--bg);
}

.custom-badge {
  margin: var(--space-sm) 0 0;
}

.input, .textarea {
  background: var(--bg);
  padding: var(--space-md);
  border-radius: var(--radius-md);
  width: 100%;
  box-sizing: border-box;
  font-size: var(--font-size-md);
  display: block;
  border: 1.5px solid var(--border);
  position: relative;
  z-index: 1;
  cursor: text;
  transition: all var(--transition-fast);
}

.input:focus, .textarea:focus {
  border-color: var(--primary-light);
  background: var(--card);
  box-shadow: 0 0 0 3px rgba(139, 90, 43, 0.1);
}

.input {
  height: 48px;
}

.picker-container {
  background: var(--bg);
  border-radius: var(--radius-md);
  border: 1.5px solid var(--border);
  transition: all var(--transition-fast);
}

.picker-container:focus-within {
  border-color: var(--primary-light);
  background: var(--card);
  box-shadow: 0 0 0 3px rgba(139, 90, 43, 0.1);
}

.mt-10 {
  margin-top: var(--space-md);
}

.picker {
  min-height: 48px;
  display: flex;
  align-items: center;
  padding: 0 var(--space-md);
  font-size: var(--font-size-md);
}

.textarea {
  height: 120px;
  padding: var(--space-md);
  line-height: 1.6;
}

.input-with-suffix {
  position: relative;
}

.suffix {
  position: absolute;
  right: var(--space-md);
  top: 50%;
  transform: translateY(-50%);
  font-size: var(--font-size-sm);
  color: var(--text-subtle);
  font-weight: 500;
}

.save-error {
  margin-top: var(--space-md);
  padding: var(--space-md);
  border-radius: var(--radius-md);
  background: rgba(220, 38, 38, 0.08);
  border: 1px solid rgba(220, 38, 38, 0.25);
}

.save-error-text {
  font-size: var(--font-size-sm);
  color: var(--danger);
  line-height: 1.5;
}

.save-btn {
  width: 100%;
  margin-top: var(--space-2xl);
  height: 52px;
  font-size: var(--font-size-lg);
  font-weight: 600;
  letter-spacing: 0.5px;
}

.save-btn[disabled] {
  opacity: 0.6;
  cursor: not-allowed;
}

.field-error {
  display: block;
  margin-top: var(--space-sm);
  font-size: var(--font-size-sm);
  color: var(--danger);
  font-weight: 500;
}
</style>
