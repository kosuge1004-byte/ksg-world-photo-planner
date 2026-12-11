import { saveToLocalStorage } from "./storage/safeLocalStorage";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { requestTimeZone } from "./network/timeZoneRequest";
import {
  Cartesian3,
} from "cesium";
import type { Viewer } from "cesium";
import { Cartesian2, Cartographic, Math as CesiumMath, ScreenSpaceEventHandler, ScreenSpaceEventType } from "cesium";
import { pickSceneSurfacePosition } from "./cesium/surfacePicking";
import { flyMapToTarget } from "./cesium/camera";

import "cesium/Build/Cesium/Widgets/widgets.css";
import "./App.css";

import { CelestialMenu } from "./components/CelestialMenu";
import { LightPollutionTileOverlay } from "./components/LightPollutionTileOverlay";
import { CelestialOverlay } from "./components/CelestialOverlay";
import { MetricsPanel } from "./components/MetricsPanel";
import { Map2DOverlay } from "./components/Map2DOverlay";
import { MapLibre2DMap } from "./components/MapLibre2DMap";
import { PinControls } from "./components/PinControls";
import { PreviewStatus } from "./components/PreviewStatus";
import { PreviewChrome } from "./components/PreviewChrome";
const CelestialTransitSearchDialog = lazy(() =>
  import("./components/CelestialTransitSearchDialog").then((m) => ({ default: m.CelestialTransitSearchDialog }))
);
import { PreviewGestureLayer } from "./components/PreviewGestureLayer";
import { PreviewMeasurementOverlay } from "./components/PreviewMeasurementOverlay";
import {
  measurePreviewDistanceMeters,
  type PreviewMeasurementPoint,
} from "./measurement/previewMeasurement";
import { ForegroundPreviewOverlay } from "./components/ForegroundPreviewOverlay";
import { projectSubjectPinToPreview } from "./preview/subjectProjection";
import { ForegroundObjectControls } from "./components/ForegroundObjectControls";
import { SpotSearchScreen } from "./components/SpotSearchScreen";
const ProjectsScreen = lazy(() =>
  import("./components/ProjectsScreen").then((m) => ({ default: m.ProjectsScreen }))
);
const CalendarScreen = lazy(() =>
  import("./components/CalendarScreen").then((m) => ({ default: m.CalendarScreen }))
);
const MoonAgeCalendarScreen = lazy(() =>
  import("./components/MoonAgeCalendarScreen").then((m) => ({ default: m.MoonAgeCalendarScreen }))
);
import { ProjectSaveDialog } from "./components/ProjectSaveDialog";
import { SharedProjectImportDialog } from "./components/SharedProjectImportDialog";
import { ProjectShareQrDialog } from "./components/ProjectShareQrDialog";
import { ProjectQrScanDialog } from "./components/ProjectQrScanDialog";
import { PlacementConfirmDialog } from "./components/PlacementConfirmDialog";
import {
  beginOperationTag,
  endOperationTag,
  startFreezeMonitoring,
} from "./diagnostics/freezeDetector";
import { CesiumIonConsentDialog } from "./components/CesiumIonConsentDialog";
import {
  decodeProjectShareCode,
  encodeProjectShareCode,
  ProjectShareCodeError,
  type SharedProjectPayloadV1,
} from "./sharing/projectShareCode";
import { TimelinePanel } from "./components/TimelinePanel";
import type { ArCameraProjection } from "./components/ArCameraScreen";
/** 精度最優先: 三脚候補は常に全範囲の本探索で求める（保存済み断面による近道を使わない）。 */
const PRECISION_FIRST_FULL_SEARCH: boolean = true;
// 2026-10-09: 自由ビューモード（被写体を使わない独立した全画面3D）。開いた時だけ読み込む。
const FreeViewScreen = lazy(() => import("./components/FreeViewScreen"));
const ArCameraScreen = lazy(() =>
  import("./components/ArCameraScreen").then((m) => ({ default: m.ArCameraScreen }))
);
import {
  requestArOrientationPermissionFromUserGesture,
  type ArTrackingSnapshot,
} from "./ar/deviceTracking";
import { TopSettingsBar } from "./components/TopSettingsBar";
import { UserNotice } from "./components/UserNotice";
import { coordinatesAtMapPixel } from "./map/webMercator";
import {
  refineSpotPresetHighestPrecision,
  type HighestPrecisionProgress,
} from "./precision/highestPrecision";
import {
  prepareRefractionWeatherContext,
  type RefractionWeatherContext,
} from "./search/refractionWeather";
import { loadPrecisionSettingsFromStorage, savePrecisionSettingsToStorage } from "./precision/precisionSettingsStorage";
import { formatEstimatedRemainingTime } from "./search/searchProgress";
import {
  buildDiagnosticDetail,
  publishUserNotice,
  subscribeUserNotices,
  toUserFacingErrorMessage,
  type UserNoticeEvent,
} from "./errors/userFeedback";
import {
  beginCesiumIonConnection,
  completeCesiumIonConnection,
  getValidCesiumIonAccessToken,
  isCesiumIonConnected,
  disconnectCesiumIon,
} from "./precision/cesiumIonConnection";

import {
  calculateCelestialHorizontalCoordinates,
  celestialVerticalAngularDiameterDegreesForId,
  calculateCelestialScreenPoints,
  calculateCelestialScreenTracks,
  calculateMilkyWayScreenPath,
} from "./cesium/celestial";
import {
  evaluateCelestialLineOfSight,
  invalidateCelestialOcclusionCaches,
  prepareCelestialLineOfSightObserver,
  thirdDimensionSourceForAccuracyMode,
} from "./cesium/celestialOcclusion";
import {
  calculateTripodCandidates,
  getLastTripodSearchDiagnostics,
  getLastCoarseScanSamples,
  getLastCenterlineScanSamples,
  getLastTripodPhysicsAudits,
  ABSOLUTE_MIN_DISTANCE_METERS,
} from "./cesium/tripodCandidates";
import {
  buildRiseSetArcTimeline,
  buildTripodCandidateRiseSetArc,
  findCarryOverRiseSetPass,
  resolveTripodCandidateArcReferenceGroundHeights,
  prioritizedRiseSetCandidateBodyIds,
  type RiseSetArcPass,
  type RiseSetCandidateBodyId,
  type TripodCandidateRiseSetArc,
} from "./cesium/tripodCandidateRiseSetArc";
import { findMoonriseOnDate, isDateKey, type MoonriseInput } from "./time/moonrise";
import {
  buildTerrainRiseSetArc,
  confirmTerrainRiseSetArc,
  farthestTripodCandidatesByBody,
  requiredTerrainBearings,
  terrainSectionBearing,
  terrainArcWindow,
  type TerrainSection,
  type TerrainSectionLookup,
} from "./cesium/tripodCandidateTerrainArc";
import { buildDisplayedTripodCandidateArcs } from "./cesium/tripodCandidateArcDisplay";
import {
  loadInteractiveTerrainWindow,
  loadTerrainSectionLookup,
  terrainSectionSourcesFor,
} from "./cache/tripodTerrainSections";
import {
  createProjectTerrainArcSnapshot,
  deleteProjectTerrainArcSnapshot,
  loadProjectTerrainArcSnapshot,
  projectTerrainArcContextKey,
  restoreProjectTerrainArcProfiles,
  restoreProjectTerrainArcs,
  saveProjectTerrainArcSnapshot,
  type ProjectTerrainArcProfiles,
  type ProjectTerrainArcSnapshot,
} from "./cache/projectTerrainArcCache";
import {
  loadPersistentTripodSeeds,
  savePersistentTripodSeeds,
  clearPersistentTripodSeeds,
} from "./cesium/tripodCandidateSeedCache";
import {
  exactTripodCacheKey,
  getExactTripodCandidates,
  setExactTripodCandidates,
} from "./cesium/tripodCandidateExactCache";
import { warmGsiDeviceTilesFromPersistentCache } from "./cesium/gsiDemTileCache";
import { alignTripodSearchBaseLines, buildTripodSearchBaseLines } from "./cesium/tripodSearchLine";
import { clearTripodSearchLineEntities, updateTripodSearchLineEntities } from "./cesium/tripodSearchLineEntities";
import { clearTripodCandidateEntities, updateTripodCandidateEntities } from "./cesium/tripodCandidateEntities";
import { loadLastSession, saveLastSessionPins } from "./storage/lastSession";
import { selectCelestialTrackPass } from "./cesium/celestialTrackPass";
import {
  clearTripodSubjectSightLineEntity,
  updateTripodSubjectSightLineEntity,
} from "./cesium/tripodSubjectSightLineEntities";
import { createMapViewer, setPreviewWireframeMode } from "./cesium/createMapViewer";
import {
  attachInteractive3dPerformance,
  sceneHasPending3dContent,
} from "./cesium/interactive3dPerformance";
import {
  calculateKarneyLineMetrics,
  calculateKarneySurfaceDistanceMeters,
} from "./geodesy/karneyGeodesic";
import {
  captureTripodPreview,
  pickTripodPreviewSurface,
  PREVIEW_INITIAL_TILE_WAIT_TIMEOUT_MS,
  PREVIEW_REFINEMENT_TILE_WAIT_TIMEOUT_MS,
} from "./cesium/previewSnapshot";
import { isAbortError } from "./utils/runtimeErrors";
import {
  setSubjectPinFromCoordinates,
  getSubjectPinPoint,
  setSubjectPinFromPosition,
  setSubjectPinFromExplicit3dPick,
} from "./cesium/subjectPin";
import {
  setTripodPin,
  setTripodPinFromCoordinates,
} from "./cesium/tripodPin";
import { HeightResolutionError, resolveGroundPoint, resolveGroundPointFrom3dSurface } from "./height/heightResolver";
import { ValidationError } from "./validation/validationService";
import { isResolvedGroundPoint } from "./types/points";
import { resolvePlateauRoofGroundPoint } from "./cesium/plateauBuildingVerification";
import { LandmarkHeightAuditPanel } from "./components/LandmarkHeightAuditPanel";
import { inspectOsmSubjectSurface, applyOsmSubjectHeightHint } from "./height/osmSubjectHeightFallback";
import {
  MIN_STRUCTURE_CLEARANCE_METERS,
  selectSubjectSurfacePoint,
  SubjectRoofResolutionError,
} from "./height/subjectSurfaceResolution";

import {
  DEFAULT_CAMERA_SETTINGS,
  DEFAULT_CAMERA_VIEW_CORRECTION,
  FOCAL_LENGTH_MAX,
  FOCAL_LENGTH_MIN,
} from "./types/camera";
import type { PrecisionSettings } from "./types/precision";

import type {
  CalculationMode,
  CameraSettings,
  CameraViewCorrection,
  PreviewFrameMode,
} from "./types/camera";
import type {
  CelestialVisibility,
  CelestialBodyId,
  CelestialOcclusion,
  CelestialOcclusionMap,
  TripodCandidate,
} from "./types/celestial";
import {
  checkingCelestialOcclusion,
  failedCelestialOcclusion,
  isCelestialOcclusionConfirmedHidden,
} from "./types/celestial";
import type { GroundPoint } from "./types/points";
import { ellipsoidalHeightMeters, withLensCenterHeight, withVerticalOffset } from "./types/points";
import {
  DEFAULT_FOREGROUND_HEIGHT_CM,
  normalizeForegroundHeightCm,
  type ForegroundObject,
} from "./types/foreground";
import type {
  SpotPresetResult,
  SpotSearchCriteria,
} from "./types/search";
import type { SpotSearchJob } from "./types/backgroundSearch";
import type { PlannerProject } from "./types/project";
import { deleteProject, loadProjects, upsertProject } from "./projectStorage";
import { addSubjectHistory, idFor, loadSubjectHistory } from "./subjectStorage";
import {
  backfillBearingProfiles,
  disableBearingProfile,
  enableBearingProfile,
  tryUseBearingProfileCache,
} from "./cache/tripodBearingProfileManager";
import { BearingProfileDownloadDialog, type BearingProfileDialogState } from "./components/BearingProfileDownloadDialog";
import { withAbortableTimeout } from "./utils/abortableSemaphore";
import type { SubjectRecord } from "./subjectStorage";
import { listDownloadedSpotData, removeDownloadedSpotData, renameDownloadedSpotData, upsertDownloadedSpotData, type DownloadedSpotDataRecord } from "./cache/downloadedSpotData";
import {
  createPendingLocalDynamicSpot,
  readEdriveDynamicSpotStatus,
  registerEdriveDynamicSpot,
  registerEdriveDynamicSpotDetailed,
  upsertLocalDynamicSpot,
} from "./cache/dynamicSpotData";
import type {
  DynamicSpotHeightSourceType,
  DynamicSpotHeightStatus,
  DynamicSpotRecord,
  DynamicSpotRegistrationInput,
} from "./types/dynamicSpot";
import { inspectDownloadedSpotStorage, type DownloadedSpotStorageSummary } from "./cache/downloadedSpotDataStats";
import { deletePersistentSiteContextsForSpot } from "./cache/siteContextPersistentCache";
import { deleteGsiDeviceTilesForDownloadedSpot } from "./cesium/gsiDemTileCache";
import {
  dateFromZonedDateTimeLocal,
  dateTextFromDaySerial,
  daySerialFromDateText,
  isValidTimeZone,
  systemTimeZone,
  zonedDateTimeLocalFromDate,
} from "./time/zonedTime";
import {
  resolveSpotLocation,
  snapSpotLocationToRegisteredLandmark,
  resolveSpotTimeZone,
  searchSpotPresets,
  subjectSurfaceHintForSpotLocation,
  registeredLandmarkAtExactPoint,
  type ResolvedSpotLocation,
  type SpotSubjectSurfaceHint,
} from "./search/spotPresetSearch";
import {
  findPrecomputedBearingProfileTarget,
  registeredProfileCoverageDistanceMeters,
} from "./data/precomputedBearingProfileTargets";
import {
  anchorToRegisteredCoordinates,
  rememberStructureHeight,
  resolveRegisteredStructureWithoutLiveHeight,
} from "./height/registeredStructureHeight";
import {
  clearActiveSpotSearchJob,
  deserializeSpotSearchResults,
  finalizeBackgroundSpotSearch,
  readActiveSpotSearchJob,
  startBackgroundSpotSearch,
  waitForBackgroundSpotSearch,
  spotSearchPreparationKey,
  spotSearchCacheState,
  markSpotSearchPrepared,
} from "./search/backgroundSpotSearch";
import type { ActiveSpotSearchJob } from "./search/backgroundSpotSearch";
import { enterElementFullscreen, exitElementFullscreen } from "./ui/fullscreen";
import {
  canOpenNativeLocationSettings,
  DeviceLocationError,
  type DeviceLocation,
  geolocationPermissionState,
  getDeviceCurrentPosition,
  isInstalledWebApp,
  isNativeAndroidApp,
  locationPermissionInstructions,
  locationSettingsPlatform,
  openNativeLocationSettings,
  openNativeSystemLocationSettings,
} from "./device/locationSettings";

// 2026-09-02変更（明示指示により）: 天体は同時に複数表示しない方針に
// 変更したため、既定値も1つだけをtrueにする。
const DEFAULT_CELESTIAL_VISIBILITY: CelestialVisibility = {
  sun: true,
  moon: false,
  milkyWay: false,
  polaris: false,
};

type DynamicSpotUiState = {
  spot: DynamicSpotRecord;
  phase: "pending-pc" | "generating" | "syncing-device" | "complete" | "failed";
  message: string;
};

/**
 * 2026-09-02追記: 天体は同時に複数表示しない方針のため、localStorage・
 * プロジェクトファイル・共有リンクなど、この方針より前に保存された
 * データ（複数trueが混在しうる）を読み込む際は、必ずここを通して
 * 「最初に見つかった1つだけをtrueにする」よう正規化する。
 */
function normalizeCelestialVisibility(value: CelestialVisibility): CelestialVisibility {
  const order: Array<keyof CelestialVisibility> = ["sun", "moon", "milkyWay", "polaris"];
  const selected = order.find((key) => value[key]) ?? "sun";
  return {
    sun: selected === "sun",
    moon: selected === "moon",
    milkyWay: selected === "milkyWay",
    polaris: selected === "polaris",
  };
}

// 選択日の前後へ延長する幅。通過の途中で線が切れないよう、前後とも12時間。
const PREVIEW_TRACK_EXTENSION_MS = 12 * 60 * 60 * 1_000;
const TRIPOD_CACHE_PREPARATION_TIMEOUT_MS = 2_000;
// 2026-09-29修正（実機診断で原因確定）:
// 固定90秒の「探索開始からの絶対上限」は廃止する。実機ログでは
// terrain #1（353点/10m）が75.1秒で正常完了した直後にterrain #2（31点/1m）へ
// 進んでいたにもかかわらず、開始から90秒という固定上限のため第2段階へ
// 約14.9秒しか与えられず、正常進行中の探索をWatchdog自身が中断していた。
// 今後は「総所要時間」ではなく「最後に進捗が観測されてからの無進捗時間」を
// 監視する。terrain:start / terrain:end 等のliveTraceEvents、または地形往復完了が
// 更新されるたびに猶予がリセットされるため、遅くても進んでいる探索は止めない。
// 一方、内部通信には個別タイムアウトがあるため、それらを超えてなお180秒間
// 一切進捗が無い場合だけ最終防衛線として中断する。
const TRIPOD_CANDIDATE_WATCHDOG_STALL_TIMEOUT_MS = 180_000;
const TRIPOD_CANDIDATE_WATCHDOG_POLL_MS = 5_000;

function getTripodCandidateLastActivityAtMs(watchdogStartedAtMs: number): number {
  const diagnostics = getLastTripodSearchDiagnostics();
  if (!diagnostics || diagnostics.startedAtMs < watchdogStartedAtMs - 1_000) {
    return watchdogStartedAtMs;
  }

  let lastActivityAtMs = Math.max(
    watchdogStartedAtMs,
    diagnostics.startedAtMs,
    diagnostics.liveLastActivityAtMs
  );
  if (typeof diagnostics.liveLastRoundTripFinishedAtMs === "number") {
    lastActivityAtMs = Math.max(lastActivityAtMs, diagnostics.liveLastRoundTripFinishedAtMs);
  }
  return lastActivityAtMs;
}

async function waitForOptionalTripodCache<T>(
  operation: Promise<T>,
  fallback: T,
  timeoutMessage: string
): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<T>((resolve) => {
        timeoutId = setTimeout(() => {
          console.warn(timeoutMessage);
          resolve(fallback);
        }, TRIPOD_CACHE_PREPARATION_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}

const LAST_MAP_STATE_STORAGE_KEY = "ksg-last-map-state-v1";

type MapType = "roadmap" | "satellite";
type MapDisplayMode = "2d" | "3d";

type LastMapState = {
  center: { latitude: number; longitude: number };
  zoom: number;
  mapType: MapType;
  displayMode: MapDisplayMode;
};

const DEFAULT_MAP_STATE: LastMapState = {
  center: { latitude: 35.658581, longitude: 139.745433 },
  zoom: 15,
  mapType: "roadmap",
  displayMode: "2d",
};

function loadLastMapState(): LastMapState {
  try {
    const saved = localStorage.getItem(LAST_MAP_STATE_STORAGE_KEY);
    if (!saved) return DEFAULT_MAP_STATE;
    const parsed = JSON.parse(saved) as Partial<LastMapState>;
    const latitude = parsed.center?.latitude;
    const longitude = parsed.center?.longitude;
    const zoom = parsed.zoom;
    const mapType = parsed.mapType ?? "roadmap";
    // 2026-09-04追記: 起動時に前回表示していた2D/3Dを復元する
    // （未保存・不正値の場合は既定どおり2Dにフォールバック）。
    const displayMode = parsed.displayMode === "3d" ? "3d" : "2d";
    if (
      !Number.isFinite(latitude) || latitude! < -90 || latitude! > 90 ||
      !Number.isFinite(longitude) || longitude! < -180 || longitude! > 180 ||
      !Number.isFinite(zoom) || zoom! < 3 || zoom! > 20 ||
      (mapType !== "roadmap" && mapType !== "satellite")
    ) {
      return DEFAULT_MAP_STATE;
    }
    return {
      center: { latitude: latitude!, longitude: longitude! },
      zoom: zoom!,
      mapType,
      displayMode,
    };
  } catch {
    return DEFAULT_MAP_STATE;
  }
}

function loadCameraSettings(): CameraSettings {
  try {
    const saved = localStorage.getItem("ksg-camera-settings");

    if (!saved) {
      return DEFAULT_CAMERA_SETTINGS;
    }

    const parsed = JSON.parse(saved) as Partial<CameraSettings> & {
      cameraHeightMeters?: number;
    };

    const focalLengthMm = parsed.focalLengthMm;
    const lensCenterHeightMeters =
      parsed.lensCenterHeightMeters ?? parsed.cameraHeightMeters;

    return {
      focalLengthMm: Number.isFinite(focalLengthMm)
        ? focalLengthMm!
        : DEFAULT_CAMERA_SETTINGS.focalLengthMm,
      lensCenterHeightMeters: Number.isFinite(lensCenterHeightMeters)
        ? lensCenterHeightMeters!
        : DEFAULT_CAMERA_SETTINGS.lensCenterHeightMeters,
    };
  } catch {
    return DEFAULT_CAMERA_SETTINGS;
  }
}

function loadCameraViewCorrection(): CameraViewCorrection {
  try {
    const parsed = JSON.parse(
      localStorage.getItem("ksg-camera-view-correction") ?? "{}"
    ) as Partial<CameraViewCorrection>;
    return {
      azimuthDegrees: Number.isFinite(parsed.azimuthDegrees)
        ? parsed.azimuthDegrees!
        : DEFAULT_CAMERA_VIEW_CORRECTION.azimuthDegrees,
      altitudeDegrees: Number.isFinite(parsed.altitudeDegrees)
        ? parsed.altitudeDegrees!
        : DEFAULT_CAMERA_VIEW_CORRECTION.altitudeDegrees,
    };
  } catch {
    return DEFAULT_CAMERA_VIEW_CORRECTION;
  }
}

function loadPrecisionSettings(): PrecisionSettings {
  return loadPrecisionSettingsFromStorage();
}

function loadCelestialVisibility(): CelestialVisibility {
  try {
    const saved = localStorage.getItem("ksg-celestial-visibility");

    if (!saved) {
      return DEFAULT_CELESTIAL_VISIBILITY;
    }

    return normalizeCelestialVisibility({
      ...DEFAULT_CELESTIAL_VISIBILITY,
      ...(JSON.parse(saved) as CelestialVisibility),
    });
  } catch {
    return DEFAULT_CELESTIAL_VISIBILITY;
  }
}

function loadCalculationMode(): CalculationMode {
  // 大気差（屈折）補正を常時適用する単一モード。
  return "pro";
}

function loadCelestialDateTime(): string {
  // 2026-10-07変更（明示指示により）: 起動時は前回終了時の日時を表示する。
  // 保存値が無い・壊れている場合だけ端末の現在日時にする。
  return loadLastSession().dateTimeLocal ??
    zonedDateTimeLocalFromDate(new Date(), systemTimeZone());
}

function loadInitialTimeZone(): string {
  // 日時は「そのタイムゾーンでの時刻」として保存されているので、組で復元する。
  return loadLastSession().timeZone ?? systemTimeZone();
}

type PlacementMode = "none" | "subject" | "tripod" | "foreground";

type AppNotice = UserNoticeEvent & {
  id: number;
  actionLabel?: string;
  onAction?: () => void;
};

function App() {
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const previewSectionRef = useRef<HTMLElement>(null);
  const mapSectionRef = useRef<HTMLElement>(null);
  const map2dStageRef = useRef<HTMLDivElement>(null);
  // 2026-09-02追記: mapRef（Cesiumコンテナ）はJSXの中で条件分岐して
  // 描画すると、条件が変わるたびにReactが別要素として作り直してしまい
  // Cesiumインスタンス・WebGLコンテキストを失う。useState(() => ...)で
  // 一度だけ生成した要素をmapRef.currentへ固定し、実際にどこへ挿入するか
  // （プレビュー内の小さい枠／3Dマップ画面の全画面）はuseEffectで
  // appendChildして制御する（後述）。
  const [mapContainerElement] = useState(() => {
    const element = document.createElement("div");
    element.className = "preview-renderer";
    element.setAttribute("aria-hidden", "true");
    return element;
  });
  const mapRef = useRef<HTMLDivElement>(mapContainerElement);
  const previewMapHostRef = useRef<HTMLDivElement>(null);
  const map3DHostRef = useRef<HTMLDivElement>(null);
  const mapViewerRef = useRef<Viewer | null>(null);
  // 2026-09-04追記: 3D地図表示中は、地図用と共有していたCesiumキャンバスが
  // プレビュー欄から離れるため、プレビューが空欄になっていた。ユーザーの
  // 希望により、3D地図表示中でも希望すれば（ボタン操作で）プレビューを
  // 同時表示できるよう、専用の2つ目のCesium Viewerをこのrefで管理する
  // （負荷が増えるため既定はOFF）。
  const previewSecondaryViewerRef = useRef<Viewer | null>(null);
  // Reactの再描画前に連続タップされても、配置対象を一意に判定する同期状態。
  const placementModeRef = useRef<PlacementMode>("none");
  // 2026-09-10追記: 3Dタップハンドラ用useEffectはmapDisplayMode等が変わった
  // 時だけ再実行され、毎レンダー作り直される関数(通常のfunction宣言、
  // useCallback化していない)を直接参照すると、エフェクト最終実行時点の
  // 古いクロージャ(古いtripodPoint/subjectPoint等を捕捉したもの)を使い
  // 続けてしまう。エフェクトを毎レンダー再実行する(タップハンドラ・
  // レンダーループを毎回作り直す)のはコストが高いため、refで常に最新の
  // 関数を指すようにして解決する。
  const placeForegroundAtCoordinatesRef = useRef<typeof placeForegroundAtCoordinates | undefined>(undefined);
  const placeTripodFromMapTapRef = useRef<typeof placeTripodFromMapTap | undefined>(undefined);
  const previewJobRef = useRef(0);
  const previewRenderQueueRef = useRef<Promise<void>>(Promise.resolve());
  const userNoticeSequenceRef = useRef(0);

  const [status, setStatus] = useState("3Dデータを読み込み中…");
  const [userNotice, setUserNotice] = useState<AppNotice | null>(null);
  const [mapInitializationAttempt, setMapInitializationAttempt] = useState(0);
  const [tripodCandidateRetrySequence, setTripodCandidateRetrySequence] = useState(0);
  const [occlusionRetrySequence] = useState(0);
  const [previewRetrySequence, setPreviewRetrySequence] = useState(0);
  const [highestPrecisionProgress, setHighestPrecisionProgress] =
    useState<HighestPrecisionProgress | null>(null);
  const [previewRefractionWeather, setPreviewRefractionWeather] =
    useState<RefractionWeatherContext | undefined>(undefined);
  const [mapReady, setMapReady] = useState(false);
  // 2026-09-04追記: 3D地図表示中の「プレビューを同時表示」トグル。
  // ONの間だけ2つ目のCesium Viewerを生成する（既定OFF、負荷を抑えるため）。
  const [previewDualViewerActive, setPreviewDualViewerActive] = useState(false);
  const [previewSecondaryViewerReady, setPreviewSecondaryViewerReady] = useState(false);
  const [previewSecondaryViewerStatus, setPreviewSecondaryViewerStatus] = useState("");
  const [previewStatus, setPreviewStatus] = useState(
    "三脚ピンと被写体点を設定してください"
  );
  const [previewViewportAspectRatio, setPreviewViewportAspectRatio] =
    useState(16 / 9);
  const [previewFrameMode, setPreviewFrameMode] =
    useState<PreviewFrameMode>("screen");

  // ピン操作などの通知は既存の画面下ステータスへ集約し、検索パネル撤去後も利用者へ伝える。
  const setSearchMessage = useCallback(
    (message: string) => setStatus(message),
    []
  );
  const showUserNotice = useCallback((
    notice: UserNoticeEvent & {
      actionLabel?: string;
      onAction?: () => void;
    }
  ) => {
    setUserNotice({
      ...notice,
      id: ++userNoticeSequenceRef.current,
    });
  }, []);

  // 2026-08-27追記: 「マップ・スライダーが原因不明に固まる」という報告への
  // 対応。開発者ツールが使えないインストール型アプリ環境でも、フリーズの
  // 発生と直前の状況を診断できるようにする（詳細はsrc/diagnostics/
  // freezeDetector.tsのコメント参照）。アプリ起動時に1回だけ監視を開始する。
  useEffect(() => startFreezeMonitoring(), []);

  // Cesium ionのOAuth認証画面から戻ってきた直後（URLに?code=...&state=...が
  // 含まれる）であれば、アクセストークンへの交換を行う。アプリ起動時に
  // 一度だけ実行すればよいため、依存配列は空にしている。
  useEffect(() => {
    const url = new URL(window.location.href);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (!code || !state) return;
    // 二重処理・履歴汚染を避けるため、まずURLからパラメータを取り除く。
    url.searchParams.delete("code");
    url.searchParams.delete("state");
    window.history.replaceState({}, "", url.toString());

    void completeCesiumIonConnection(code, state)
      .then(() => {
        showUserNotice({
          key: "cesium-ion-connection",
          tone: "warning",
          message: "Cesium ionアカウントを接続しました。Googleタイルモードが利用できます。",
        });
        // 2026-08-26追記: 以前はここで通知を出すだけで、実際の3D地図
        // 初期化処理（Cesium ionトークンの取得〜Googleタイルの読み込み）を
        // 再実行するトリガーが無く、「接続しました」と表示されても
        // 標準モード（国土地理院地図）のまま固定される不具合があった。
        // mapInitializationAttemptを更新し、3D地図の初期化useEffectを
        // 明示的に再実行させる。
        setMapInitializationAttempt((current) => current + 1);
      })
      .catch((error) => {
        console.warn("Cesium ion接続に失敗しました", error);
        showUserNotice({
          key: "cesium-ion-connection",
          tone: "error",
          // 内部のエラー文は画面に出さず、「詳細をコピー」の中身にだけ入れる。
          message: "Cesium ionアカウントの接続に失敗しました。もう一度お試しください。",
          diagnosticDetail: buildDiagnosticDetail("Cesium ion接続", error),
        });
      });
  }, [showUserNotice]);
  const [spotSearchOpen, setSpotSearchOpen] = useState(false);
  const [arCameraOpen, setArCameraOpen] = useState(false);
  // 2026-10-09: 自由ビューモード。開いている間だけ、共有Cesiumコンテナをこの画面の
  // ホスト（freeViewHost）へ移す。開いた瞬間の設定を初期値としてコピーして渡し、
  // 通常画面の三脚ピン・被写体ピン・日時・カメラ設定は自由ビューから変更しない。
  const [freeViewSession, setFreeViewSession] = useState<{
    observer: GroundPoint | null;
    focalLengthMm: number;
    lensCenterHeightMeters: number;
    dateTimeLocal: string;
    timeZone: string;
    searchCenter: { latitude: number; longitude: number } | null;
  } | null>(null);
  const freeViewOpen = freeViewSession !== null;
  const [freeViewHost, setFreeViewHost] = useState<HTMLDivElement | null>(null);
  const [freeViewAttached, setFreeViewAttached] = useState(false);
  const getMapViewer = useCallback(() => mapViewerRef.current, []);
  // 2026-09-02変更: 別画面のモーダルではなく、今の2Dマップ（画面下部の
  // map-section）自体を3D表示へ切り替えられる、永続的な設定にする。
  // 2026-09-04追記: 常に2Dで起動していた不具合を修正し、前回終了時に
  // 表示していた2D/3Dを復元する（初回起動・未保存時は既定の2D）。
  const [mapDisplayMode, setMapDisplayMode] = useState<"2d" | "3d">(
    () => loadLastMapState().displayMode
  );
  const map3DRenderLoopRef = useRef<number | null>(null);
  const [arTracking, setArTracking] = useState<ArTrackingSnapshot>({ location: null, orientation: null });
  const [arCameraProjection, setArCameraProjection] = useState<ArCameraProjection | null>(null);
  const [arSearchTripod, setArSearchTripod] = useState<GroundPoint | null>(null);
  const [arSearchCameraSettings, setArSearchCameraSettings] = useState<CameraSettings | null>(null);
  const [arSearchAspectRatio, setArSearchAspectRatio] = useState<number | null>(null);
  const [projectSaveTripodOverride, setProjectSaveTripodOverride] = useState<GroundPoint | null>(null);
  const [celestialTransitSearchOpen, setCelestialTransitSearchOpen] = useState(false);
  const openCelestialTransitSearch = useCallback(() => {
    setArSearchTripod(null);
    setArSearchCameraSettings(null);
    setArSearchAspectRatio(null);
    setCelestialTransitSearchOpen(true);
  }, []);
  const [savedPlansOpen, setSavedPlansOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [moonAgeCalendarOpen, setMoonAgeCalendarOpen] = useState(false);
  const [projectSaveOpen, setProjectSaveOpen] = useState(false);
  const [projects, setProjects] = useState<PlannerProject[]>(loadProjects);
  // 「プリセットから読み込んだのに確定線が未準備」とならないよう、
  // 現在開いているプリセットIDと、IndexedDBから読んだ確定線を保持する。
  // 線本体はlocalStorageのPlannerProjectへ入れず、旧データと容量上限を守る。
  const [activePlannerProjectId, setActivePlannerProjectId] = useState<string | null>(null);
  const [loadedProjectTerrainArc, setLoadedProjectTerrainArc] = useState<{
    projectId: string;
    snapshot: ProjectTerrainArcSnapshot | null;
  } | null>(null);
  const savedProjectTerrainArcSignaturesRef = useRef<Map<string, string>>(new Map());
  const [subjectHistory, setSubjectHistory] = useState<SubjectRecord[]>(loadSubjectHistory);
  // 2026-09-09追記: 新規保存が完了した直後だけ、一覧を開いて名称編集欄を出すための通知。
  const [justSavedDownload, setJustSavedDownload] =
    useState<{ token: number; id: string } | null>(null);
  const justSavedDownloadTokenRef = useRef(0);
  // 2026-09-09追記（お気に入り機能の廃止）: 「お気に入り」は「ダウンロード済み
  // データ」と実質的に同じ役割を担っていたため統合した。保存対象の選択は
  // downloadedSpotDataそのものが担い、名称編集もそちらへ移管した
  // （renameDownloadedSpotData参照）。
  // 2026-09-05追記: お気に入り登録時の「三脚候補データを端末に保存しますか」
  // ダイアログの状態と、ダウンロード中断用のAbortController。
  const [bearingProfileDialog, setBearingProfileDialog] = useState<BearingProfileDialogState | null>(null);
  // progress自体はダウンロード中1秒未満の間隔で更新される可能性がある
  // オブジェクトなので、参照ではなく真偽値だけをuseEffectの依存に使う
  // （そうしないと進捗が動くたびに他のエフェクトが再実行されてしまう）。
  const isBearingProfileDownloadActive = bearingProfileDialog?.progress != null;
  const bearingProfilePendingRef = useRef<{
    record: SubjectRecord;
    subjectPoint: GroundPoint;
    forceRefresh?: boolean;
    /** 計算済みデータの範囲を超える分を、時間のかかる1方位ずつの直接取得で集めてよい。 */
    allowSlowDirectDownload?: boolean;
  } | null>(null);
  const bearingProfileAbortRef = useRef<AbortController | null>(null);
  // 2026-09-09追記: 「保存済みか」はdownloadedSpotDataだけを唯一の情報源とする
  // ようにしたため、UI専用に保持していたbearingProfileEnabledIdsは廃止した。
  const [downloadedSpotData, setDownloadedSpotData] = useState<DownloadedSpotDataRecord[]>(
    () => listDownloadedSpotData()
  );
  const [dynamicSpotUi, setDynamicSpotUi] = useState<DynamicSpotUiState | null>(null);
  const dynamicSpotControllerRef = useRef<AbortController | null>(null);
  const dynamicSpotHydratingRef = useRef<Set<string>>(new Set());
  useEffect(() => () => dynamicSpotControllerRef.current?.abort(), []);
  const [downloadedSpotStorageSummary, setDownloadedSpotStorageSummary] = useState<DownloadedSpotStorageSummary | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (!spotSearchOpen || downloadedSpotData.length === 0) {
      if (downloadedSpotData.length === 0) setDownloadedSpotStorageSummary(null);
      return () => { cancelled = true; };
    }
    void inspectDownloadedSpotStorage(downloadedSpotData).then((summary) => {
      if (!cancelled) setDownloadedSpotStorageSummary(summary);
    });
    return () => { cancelled = true; };
  }, [spotSearchOpen, downloadedSpotData]);

  const [sharedImportPayload, setSharedImportPayload] =
    useState<SharedProjectPayloadV1 | null>(null);
  const [sharedImportBusy, setSharedImportBusy] = useState(false);
  const [sharedImportError, setSharedImportError] = useState<string | null>(null);
  const [qrShareUrl, setQrShareUrl] = useState<string | null>(null);
  const [qrShareProjectName, setQrShareProjectName] = useState("");
  const [qrScanOpen, setQrScanOpen] = useState(false);
  const [pendingPlacement, setPendingPlacement] = useState<
    {
      kind: "subject" | "tripod" | "person";
      commit: (offsetMeters: number) => Promise<void>;
      /** 2D地図でタップした場所。確定するまで仮のピンを出す。 */
      coordinates?: { latitude: number; longitude: number };
    } | null
  >(null);
  // 2026-10-10: 配置モードを使わない直接タップ（三脚の優先配置）で、高さを確定している間の仮のピン。
  const [directTapPendingPin, setDirectTapPendingPin] =
    useState<{ kind: "tripod"; latitude: number; longitude: number } | null>(null);
  const [pendingPlacementOffsetMeters, setPendingPlacementOffsetMeters] = useState(0);
  const [pendingPlacementBusy, setPendingPlacementBusy] = useState(false);
  const [pendingPlacementError, setPendingPlacementError] = useState<string | null>(null);

  const [subjectPoint, setSubjectPoint] =
    useState<GroundPoint | null>(null);
  const [tripodPoint, setTripodPoint] =
    useState<GroundPoint | null>(null);
  // 2026-08-28追記: 三脚探索のuseEffectが、視線方向の観測点として
  // tripodPointの最新値を参照する際に使う。あえて依存配列には含めず、
  // このrefだけを参照することで、「候補点計算中の概算地点に三脚を
  // 仮設置しても、進行中の精密計算を中断・やり直しさせない」を実現する
  // （setTripodPoint自体は今まで通り呼ばれるが、それだけでは探索の
  // useEffectを再トリガーしなくなる）。
  const tripodPointRef = useRef(tripodPoint);
  tripodPointRef.current = tripodPoint;
  const [foregroundObjects, setForegroundObjects] = useState<ForegroundObject[]>([]);
  const foregroundObject = foregroundObjects[0] ?? null;
  // 人物を配置する前に指定した身長を保持し、配置時の初期サイズへ使用する。
  const [plannedForegroundHeightCm, setPlannedForegroundHeightCm] = useState(DEFAULT_FOREGROUND_HEIGHT_CM);
  const plannedForegroundHeightCmRef = useRef(DEFAULT_FOREGROUND_HEIGHT_CM);
  const foregroundTerrainTimerRef = useRef<number | null>(null);
  const foregroundTerrainRequestRef = useRef(0);
  const geoidBackfillRequestRef = useRef(0);
  const currentLocationRequestRef = useRef(0);
  const currentLocationMessageTimerRef = useRef<number | null>(null);
  const [currentLocationPending, setCurrentLocationPending] = useState(false);
  const [currentLocationMessage, setCurrentLocationMessage] = useState("");
  const [currentLocationPermissionDenied, setCurrentLocationPermissionDenied] =
    useState(false);
  const [currentLocationSettingsTarget, setCurrentLocationSettingsTarget] =
    useState<"app" | "system-location">("app");

  const [subjectPlacementActive, setSubjectPlacementActive] =
    useState(false);
  const [tripodPlacementActive, setTripodPlacementActive] =
    useState(false);
  const [foregroundPlacementActive, setForegroundPlacementActive] = useState(false);
  const [previewSubjectPicking, setPreviewSubjectPicking] = useState(false);

  const [cameraSettings, setCameraSettings] =
    useState<CameraSettings>(loadCameraSettings);
  const [previewViewCorrection, setPreviewViewCorrection] =
    useState<CameraViewCorrection>(loadCameraViewCorrection);
  const [previewMeasuring, setPreviewMeasuring] = useState(false);
  const [previewMeasurePoints, setPreviewMeasurePoints] = useState<PreviewMeasurementPoint[]>([]);
  const [mapMeasuring, setMapMeasuring] = useState(false);
  const [mapMeasureDistanceMeters, setMapMeasureDistanceMeters] = useState<number | null>(null);
  const [mapMeasureStart, setMapMeasureStart] = useState<GroundPoint | null>(null);

  // 2026-09-02追記: mapRef（Cesiumコンテナ、useStateで1度だけ生成した
  // 安定した要素）を、2D表示中はプレビュー用の小さい枠
  // （previewMapHostRef）へ、3D表示中は画面下部の地図欄そのもの
  // （map3DHostRef、MapLibre2DMapと入れ替わる位置）へappendChildで
  // 挿入する。要素そのものは同一のままホスト先だけ変わるので、Cesium
  // インスタンス・WebGLコンテキストは維持される。
  useEffect(() => {
    // 2026-10-09: 自由ビューモード中は、同じコンテナをその画面のホストへ移す
    // （2つ目のViewerは作らない）。閉じると従来のホストへ戻る。
    const host = freeViewOpen
      ? freeViewHost
      : mapDisplayMode === "3d" ? map3DHostRef.current : previewMapHostRef.current;
    const element = mapRef.current;
    if (!host || !element) {
      setFreeViewAttached(false);
      return;
    }
    if (element.parentElement !== host) host.appendChild(element);
    setFreeViewAttached(freeViewOpen);
    // 2026-09-02追記（実機診断より）: appendChildでコンテナを移動しても、
    // Cesiumはキャンバスの実ピクセルサイズ・カメラのアスペクト比を
    // 自動では再計算しない。手動でresize()を呼ばないと、タッチ座標と
    // 実際のレンダリング座標がズレ、ドラッグ操作が正しく反映されない
    // （「表示はされるが動かせない」）。サイズ確定を待つため次フレームで
    // 呼ぶ。
    const viewer = mapViewerRef.current;
    if (viewer && !viewer.isDestroyed()) {
      requestAnimationFrame(() => {
        if (viewer.isDestroyed()) return;
        viewer.resize();
        viewer.scene.requestRender();
      });
    }
  }, [mapDisplayMode, mapReady, freeViewOpen, freeViewHost]);

  // 2026-09-02追記: 画面下部の地図を3D表示にしている間だけ、Cesiumの操作
  // （パン/ズーム/回転、既存のダブルタップズームも含む）を有効化し、
  // シングルタップでの三脚配置ハンドラを追加する。既存の2Dマップの
  // 「何も配置モードを選んでいない時のタップ＝現在の三脚候補計算を
  // 中断してタップ位置へ三脚を優先配置する」という現行仕様
  // （placeTripodFromMapTap）をそのまま流用し、3D表示専用の別ロジックは
  // 作らない。2D表示中はCesiumの自動描画ループが止まったままなので
  // （useDefaultRenderLoop = false）、3D表示中だけ手動でレンダー
  // ループを回す。
  useEffect(() => {
    // 自由ビューモード中は、3D地図の操作・タップでのピン配置・描画ループを止める
    // （同じViewerを自由ビューが使うため）。閉じるとこのeffectが再実行されて元へ戻る。
    if (mapDisplayMode !== "3d" || freeViewOpen) return;
    const viewer = mapViewerRef.current;
    if (!viewer || viewer.isDestroyed()) return;

    viewer.scene.screenSpaceCameraController.enableInputs = true;
    const mapElement = mapRef.current;
    if (mapElement) mapElement.style.pointerEvents = "auto";

    const tapHandler = new ScreenSpaceEventHandler(viewer.scene.canvas);
    tapHandler.setInputAction((movement: { position: Cartesian2 }) => {
      if (viewer.isDestroyed() || mapMeasuring) return;
      const surfacePosition = pickSceneSurfacePosition(viewer, movement.position);
      if (!surfacePosition) {
        setSearchMessage("3D表面位置を取得できませんでした。建物・地形が表示されている場所をもう一度タップしてください");
        return;
      }

      const placementMode = placementModeRef.current;
      if (placementMode === "foreground") {
        openPlacementConfirm("person", async (offsetMeters) => {
          const ground = await resolveGroundPointFrom3dSurface(surfacePosition, "人物配置地点");
          const placed = placeForegroundAtCoordinatesRef.current?.(
            ground.latitude,
            ground.longitude,
            ground.ellipsoidalHeightMeters + offsetMeters,
            false,
            undefined,
            "map-3d-surface"
          );
          if (!placed) throw new Error("人物を配置できませんでした");
          setSearchMessage("人物を3D表面に配置しました。ドラッグして移動できます");
        });
        return;
      }

      if (placementMode === "subject") {
        openPlacementConfirm("subject", async (offsetMeters) => {
          const rawPoint = await setSubjectPinFromExplicit3dPick(
            viewer,
            surfacePosition,
            "3Dマップ指定地点"
          );
          const point = offsetMeters !== 0
            ? withLensCenterHeight(rawPoint, offsetMeters, rawPoint.label)
            : rawPoint;
          if (offsetMeters !== 0) {
            setSubjectPinFromPosition(
              viewer,
              Cartesian3.fromDegrees(point.longitude, point.latitude, point.height),
              point.label,
              point
            );
          }
          commitManuallyPlacedSubject(point);
          const center = { latitude: point.latitude, longitude: point.longitude };
          mapCenterRef.current = center;
          setMapCenter(center);
          setSearchMessage(
            `被写体ピンを配置しました：${point.latitude.toFixed(6)}, ${point.longitude.toFixed(6)}`
          );
        });
        return;
      }

      if (placementMode === "tripod") {
        openPlacementConfirm("tripod", async (offsetMeters) => {
          const rawPoint = await resolveGroundPointFrom3dSurface(surfacePosition, "三脚位置");
          const point = offsetMeters !== 0
            ? withVerticalOffset(rawPoint, offsetMeters, "三脚ピン")
            : rawPoint;
          setTripodPin(
            viewer,
            Cartesian3.fromDegrees(point.longitude, point.latitude, point.height),
            point
          );
          setTripodPoint(point);
          tripodPointRef.current = point;
          const center = { latitude: point.latitude, longitude: point.longitude };
          mapCenterRef.current = center;
          setMapCenter(center);
          setSearchMessage(
            `三脚ピンを配置しました：${point.latitude.toFixed(6)}, ${point.longitude.toFixed(6)}`
          );
        });
        return;
      }

      const cartographic = Cartographic.fromCartesian(surfacePosition);
      if (!cartographic) return;
      void placeTripodFromMapTapRef.current?.({
        latitude: CesiumMath.toDegrees(cartographic.latitude),
        longitude: CesiumMath.toDegrees(cartographic.longitude),
      });
    }, ScreenSpaceEventType.LEFT_CLICK);

    // 2026-10-08: 表示速度の改善。以前は毎フレーム必ず描画を要求していたため、
    // 何も動いていない間も常に全力で描画し続け、端末が熱を持って処理が落ちる
    // 原因になっていた。視点の移動やタイルの到着時はCesium自身が描画を行うので
    // （requestRenderMode）、こちらからの強制描画は0.25秒に1回だけにする。
    // 強制描画を完全にやめないのは、描画要求を出し忘れた更新があっても
    // 0.25秒以内に必ず画面へ反映されるようにするため。
    const ACTIVE_RENDER_INTERVAL_MS = 1000 / 30;
    const IDLE_RENDER_INTERVAL_MS = 250;
    const performanceController = attachInteractive3dPerformance(viewer);
    let lastRenderAt = 0;
    let rafId: number | null = null;
    const renderLoop = (now: number) => {
      if (viewer.isDestroyed()) return;
      const active = performanceController.isInteracting() || sceneHasPending3dContent(viewer);
      const interval = active ? ACTIVE_RENDER_INTERVAL_MS : IDLE_RENDER_INTERVAL_MS;
      if (now - lastRenderAt >= interval) {
        lastRenderAt = now;
        viewer.scene.requestRender();
        viewer.render();
      }
      rafId = requestAnimationFrame(renderLoop);
    };
    rafId = requestAnimationFrame(renderLoop);
    map3DRenderLoopRef.current = rafId;

    // 画面回転・キーボード表示等でホストのサイズが変わっても追従できる
    // よう、3D表示中はwindowのresizeも監視する。
    const handleWindowResize = () => {
      if (viewer.isDestroyed()) return;
      viewer.resize();
      viewer.scene.requestRender();
    };
    window.addEventListener("resize", handleWindowResize);

    return () => {
      tapHandler.destroy();
      window.removeEventListener("resize", handleWindowResize);
      if (rafId !== null) cancelAnimationFrame(rafId);
      performanceController.dispose();
      map3DRenderLoopRef.current = null;
      if (!viewer.isDestroyed()) {
        viewer.scene.screenSpaceCameraController.enableInputs = false;
      }
      if (mapElement) mapElement.style.pointerEvents = "";
    };
  }, [
    mapDisplayMode,
    mapReady,
    freeViewOpen,
    subjectPlacementActive,
    tripodPlacementActive,
    foregroundPlacementActive,
    mapMeasuring,
    setSearchMessage,
  ]);

  const [precisionSettings, setPrecisionSettings] =
    useState<PrecisionSettings>(loadPrecisionSettings);
  // BYOA化: ARカメラ画面（ArCameraScreen経由でArCesiumOverlayへ渡す）でも
  // 高精度モードを使う場合、ユーザー自身のCesium ionトークンが必要になる。
  // メイン3D地図側（authorizeHighPrecision内）とは別の場所で消費されるため、
  // ここでもstateとして保持し、accuracyModeが変わるたびに取得し直す。
  const [arCesiumIonToken, setArCesiumIonToken] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (precisionSettings.accuracyMode !== "highest") {
      setArCesiumIonToken(undefined);
      return;
    }
    let cancelled = false;
    void getValidCesiumIonAccessToken().then((token) => {
      if (!cancelled) setArCesiumIonToken(token ?? undefined);
    });
    return () => {
      cancelled = true;
    };
  }, [precisionSettings.accuracyMode]);

  // 設定画面（TopSettingsBar）で接続状態の表示・解除ボタンを出すための
  // state。アプリ起動時とaccuracyMode変更時に確認し直す。
  const [cesiumIonConnected, setCesiumIonConnectedState] = useState(() => isCesiumIonConnected());
  useEffect(() => {
    setCesiumIonConnectedState(isCesiumIonConnected());
  }, [precisionSettings.accuracyMode, arCesiumIonToken]);
  const handleDisconnectCesiumIon = useCallback(() => {
    disconnectCesiumIon();
    setCesiumIonConnectedState(false);
    setArCesiumIonToken(undefined);
    showUserNotice({
      key: "cesium-ion-connection",
      tone: "warning",
      message: "Cesium ionアカウントの接続を解除しました。",
    });
    // 3D地図がGoogleタイルモードで表示中だった場合、標準モードへ
    // 切り替わるよう地図の初期化処理を再実行させる。
    setMapInitializationAttempt((current) => current + 1);
  }, [showUserNotice]);

  // 2026-08-26追記: Cesium社（Bentley Systems）担当者からの回答に基づき、
  // 「アプリケーションや利用規約等において、利用者が適切なCesium ion
  // プランおよびライセンスを購入するよう案内いただくことをお勧めします」
  // との推奨があったため、OAuth認証画面へ直接飛ばす前に、必ず
  // CesiumIonConsentDialog（規約・プランに関する案内、リンク付き）を
  // 表示し、明示的な同意を得てから接続を開始する。
  const [cesiumIonConsentOpen, setCesiumIonConsentOpen] = useState(false);
  const requestCesiumIonConnection = useCallback(() => {
    setCesiumIonConsentOpen(true);
  }, []);
  const handleConfirmCesiumIonConsent = useCallback(() => {
    setCesiumIonConsentOpen(false);
    void beginCesiumIonConnection().then((url) => {
      window.location.href = url;
    });
  }, []);

  const [calculationMode] = useState<CalculationMode>(loadCalculationMode);
  const [timeZone, setTimeZone] = useState(loadInitialTimeZone);

  const [celestialMenuOpen, setCelestialMenuOpen] = useState(true);
  const initialMapStateRef = useRef<LastMapState>(loadLastMapState());
  const [mapType, setMapType] = useState<MapType>(initialMapStateRef.current.mapType);
  const [mapZoom, setMapZoom] = useState(initialMapStateRef.current.zoom);
  const [mapSize, setMapSize] = useState({ width: 1, height: 1 });
  const [mapCenter, setMapCenter] = useState(
    initialMapStateRef.current.center
  );
  const [mapTool, setMapTool] = useState<"none" | "pin" | "metrics">("none");
  const pinToolButtonRef = useRef<HTMLButtonElement>(null);
  const pinDrawerRef = useRef<HTMLDivElement>(null);
  const [celestialVisibility, setCelestialVisibility] =
    useState<CelestialVisibility>(loadCelestialVisibility);
  const [lightPollutionEnabled, setLightPollutionEnabled] = useState(false);
  const [celestialOcclusion, setCelestialOcclusion] =
    useState<CelestialOcclusionMap>({});
  const [milkyWayLineOfSight, setMilkyWayLineOfSight] =
    useState<Partial<Record<number, boolean>>>({});
  const [tripodCandidates, setTripodCandidates] =
    useState<TripodCandidate[]>([]);
  const tripodCandidateContexts = useRef(new WeakMap<TripodCandidate, {
    subject: GroundPoint;
    timestampMilliseconds: number;
    lensCenterHeightMeters: number;
    calculationMode: CalculationMode;
    refractionWeather?: RefractionWeatherContext;
    accuracyMode: PrecisionSettings["accuracyMode"];
    refractionMode: PrecisionSettings["refractionCorrectionMode"];
    maxDistanceMeters: number;
    doubleCheckEnabled: boolean;
  }>());
  // 2026-09-02変更（明示指示により）: 計算中の暫定候補（地形未確認の
  // 理論値）は地図に表示しない方針となったため撤去した。表示するのは
  // 地形確認まで完了した確定候補（tripodCandidates）のみ。
  const [tripodCandidateSelectionOpen, setTripodCandidateSelectionOpen] =
    useState(false);
  const tripodCandidatesRef = useRef<TripodCandidate[]>([]);
  // 同一被写体であれば前回の確定結果を次の探索の距離ヒントに使う。
  // tripodCandidatesRef は進行中の部分結果で更新されるため、確定値は別refで保持する。
  const lastConfirmedTripodCandidatesRef = useRef<TripodCandidate[]>([]);
  const lastConfirmedTripodSubjectRef = useRef<{ latitude: number; longitude: number } | null>(null);
  // 同一入力での重複計算を防ぐin-flight識別子。keyだけでは、中断した旧探索と
  // 同じ入力で直ちに再開した新探索を区別できないため、runIdも保持する。
  const tripodCalculationInFlightRef = useRef<{ key: string; runId: number } | null>(null);
  const tripodCalculationRunIdRef = useRef(0);
  // 手動の三脚タップは候補精密計算より優先する。候補計算がDEM/API通信を
  // 占有している最中でも、ユーザーが選んだ地点を待たせないため現在の探索を
  // 明示的に中断し、手動配置完了後に同条件の探索を自動再開する。
  const tripodCalculationAbortRef = useRef<AbortController | null>(null);
  // 2026-08-25追記: 前回の確定候補（tripodCandidatesRef）を距離ヒントとして
  // 再利用する仕組みは、天体IDだけをキーにしており「どの被写体で見つかった
  // 距離か」を区別していなかった。そのため被写体を切り替えた直後は、
  // 前の被写体での距離が誤ったヒントとして使われ、まずヒント周辺を無駄に
  // 探索してから改めて全距離走査するという二度手間が生じ、体感速度が
  // 大きく悪化する原因になっていた。ここで直前に検索した被写体の緯度経度を
  // 保持し、被写体が変わっていたら距離ヒントを使わないようにする。
  const tripodHintSubjectRef = useRef<{ latitude: number; longitude: number } | null>(null);
  const [tripodCandidateCalculationStatus, setTripodCandidateCalculationStatus] =
    useState<"idle" | "calculating" | "complete" | "no-solution" | "error" | "paused">("idle");

  /**
   * 手動で被写体ピンを置き直す時は、旧座標で確定した点を新座標の結果として
   * 一瞬でも表示しない。旧候補の距離は10m以内なら次の精密探索の初期ヒントに
   * だけ使われ、必ず新座標で検証される。DEMタイルのキャッシュもそのまま再利用する。
   */
  function commitManuallyPlacedSubject(point: GroundPoint): void {
    tripodCalculationAbortRef.current?.abort();
    lastConfirmedTripodCandidatesRef.current = [];
    lastConfirmedTripodSubjectRef.current = null;
    setTripodCandidates([]);
    setTripodCandidateCalculationStatus("idle");
    setSubjectPoint(point);
  }

  // 2026-08-26追記: インストール型アプリ環境（PWA/専用アプリ）では
  // ブラウザの開発者ツールが使えないため、「計算中のまま何分も動かない」
  // 状態が、本当に処理が進んでいる（遅いだけ）のか完全に停止している
  // （デッドロック等）のかを、アプリの中だけで判別できるようにする。
  // 計算開始から15秒経過してもまだ計算中なら、通信回数・最後の通信から
  // の経過秒数を自動的に画面へ表示する。
  const TRIPOD_PROGRESS_DISPLAY_DELAY_MS = 15_000;
  const [tripodProgressSnapshot, setTripodProgressSnapshot] = useState<{
    elapsedSeconds: number;
    roundTripCount: number;
    secondsSinceLastRoundTrip: number | null;
  } | null>(null);
  useEffect(() => {
    if (tripodCandidateCalculationStatus !== "calculating") {
      setTripodProgressSnapshot(null);
      return;
    }
    // 2026-09-02変更（合理化）: 経過秒数の表示は1秒刻みで正確である必要は
    // なく、2秒間隔でも体感上は問題ない。計算中（最大30秒超）ずっと動く
    // 定期的な再描画の頻度を半分にする。
    const intervalId = window.setInterval(() => {
      const diagnostics = getLastTripodSearchDiagnostics();
      if (!diagnostics || diagnostics.finishedAtMs !== null) return;
      const now = Date.now();
      const elapsedMs = now - diagnostics.startedAtMs;
      if (elapsedMs < TRIPOD_PROGRESS_DISPLAY_DELAY_MS) {
        setTripodProgressSnapshot(null);
        return;
      }
      setTripodProgressSnapshot({
        elapsedSeconds: Math.round(elapsedMs / 1000),
        roundTripCount: diagnostics.liveRoundTripCount,
        secondsSinceLastRoundTrip: diagnostics.liveLastRoundTripFinishedAtMs
          ? Math.round((now - diagnostics.liveLastRoundTripFinishedAtMs) / 1000)
          : null,
      });
    }, 2_000);
    return () => window.clearInterval(intervalId);
  }, [tripodCandidateCalculationStatus]);

  const [tripodDiagnosticsCopyState, setTripodDiagnosticsCopyState] =
    useState<"idle" | "copied" | "failed">("idle");
  const handleCopyTripodDiagnostics = useCallback(async () => {
    const diagnostics = getLastTripodSearchDiagnostics();
    if (!diagnostics) return;
    const elapsedSeconds = diagnostics.finishedAtMs
      ? ((diagnostics.finishedAtMs - diagnostics.startedAtMs) / 1000).toFixed(1)
      : "計測中";
    const lines = [
      "[AstroSight三脚探索診断]",
      `日時: ${new Date().toISOString()}`,
      `所要時間: ${elapsedSeconds}秒`,
      `総確定時間(ms): ${diagnostics.totalElapsedMs !== null ? Math.round(diagnostics.totalElapsedMs) : "計測中"}`,
      `地形タイルキャッシュ: サーバーヒット${diagnostics.cacheHitBatchCount}回・サーバーミス${diagnostics.cacheMissBatchCount}回・` +
        `メモリヒット${diagnostics.cacheMemoryHitCount}回・同時要求共有${diagnostics.cacheSharedCount}回・` +
        `サーバー不使用/障害${diagnostics.cacheBypassCount}回`,
      `端末内タイルキャッシュ（サーバー到達前）: メモリヒット${diagnostics.localTileMemoryHitCount}回・` +
        `IndexedDBヒット${diagnostics.localTileIndexedDbHitCount}回・未収載${diagnostics.localTileDecodeMissCount}回`,
      "天体別内訳:",
      ...Object.entries(diagnostics.perCelestialBody).map(([label, entry]) => {
        const failRate = entry.terrainRequestedPoints > 0
          ? `${Math.round((entry.terrainFailedPoints / entry.terrainRequestedPoints) * 100)}%`
          : "0%";
        return `  ${label}: 交点候補${entry.initialSolutionCount}件→確定${entry.convergedCount}件` +
          `（地形取得${entry.terrainRequestedPoints}点中${entry.terrainFailedPoints}点失敗=${failRate}）` +
          `（距離ヒント: ${entry.distanceHintUsed ? "使用" : "未使用"}` +
          `${entry.distanceHintMeters !== undefined ? `・${Math.round(entry.distanceHintMeters)}m` : ""}）` +
          `（通信: ${entry.terrainRoundTripCount}回・` +
          `合計${(entry.terrainRoundTripTotalMs / 1000).toFixed(1)}秒・` +
          `平均${entry.terrainRoundTripCount > 0 ? Math.round(entry.terrainRoundTripTotalMs / entry.terrainRoundTripCount) : 0}ms/回）` +
          `（初期探索${(entry.initialScanMs / 1000).toFixed(2)}秒・` +
          `気象${(entry.weatherResolveMs / 1000).toFixed(2)}秒・` +
          `水面判定${(entry.waterSurfaceCheckMs / 1000).toFixed(2)}秒・` +
          `収束反復${(entry.convergenceLoopMs / 1000).toFixed(2)}秒・` +
          `精密化${(entry.refinementMs / 1000).toFixed(2)}秒・` +
          `ダブルチェック${(entry.doubleCheckMs / 1000).toFixed(2)}秒・` +
          `天体総時間${(entry.totalBodyMs / 1000).toFixed(2)}秒）` +
          `（除外理由: ${Object.keys(entry.rejectionReasons).length > 0
            ? Object.entries(entry.rejectionReasons).map(([reason, count]) => `${reason}=${count}`).join(" / ")
            : "なし"}）` +
          // 2026-08-29追記: 「交点候補N件→確定M件」なのに除外理由が0件、
          // という数の不整合が実機で報告された。見つかった全ての初期交点
          // 候補について、確定/棄却/重複除去/処理失敗のいずれになったかを
          // 1件ずつ示すことで、reject()を経由しない失敗（同じ地点への
          // 重複収束を含む）も含めて全件の行方を追えるようにする。
          (entry.intersectionOutcomes.length > 0
            ? `（初期交点の内訳: ${entry.intersectionOutcomes.map((outcome, index) =>
                `#${index + 1} 初期距離=${Number.isFinite(outcome.initialDistanceMeters) ? outcome.initialDistanceMeters.toFixed(1) : "-"}m` +
                ` → ${outcome.outcome}` +
                `${outcome.finalDistanceMeters !== null ? `(最終${outcome.finalDistanceMeters.toFixed(2)}m)` : ""}`
              ).join(" | ")}）`
            : "") +
          (entry.finalEvaluations.length > 0
            ? `（最終判定詳細: ${entry.finalEvaluations.map((evaluation, index) =>
                `#${index + 1} ${evaluation.reason}` +
                ` 距離=${evaluation.distanceMeters !== null ? evaluation.distanceMeters.toFixed(2) : "-"}m` +
                ` 方位誤差=${evaluation.azimuthErrorDegrees !== null ? evaluation.azimuthErrorDegrees.toFixed(6) : "-"}°` +
                ` 仰角誤差=${evaluation.altitudeErrorDegrees !== null ? evaluation.altitudeErrorDegrees.toFixed(6) : "-"}°` +
                ` dx=${evaluation.dxPercent !== null ? evaluation.dxPercent.toFixed(4) : "-"}%` +
                ` dy=${evaluation.dyPercent !== null ? evaluation.dyPercent.toFixed(4) : "-"}%` +
                ` 前方=${evaluation.inFront === null ? "-" : evaluation.inFront ? "yes" : "no"}` +
                ` 精密化パス=${evaluation.refinementPassesUsed ?? "-"}` +
                ` 1パス目スコア=${evaluation.firstPassScorePercent !== null ? evaluation.firstPassScorePercent.toFixed(4) : "-"}%` +
                ` 最終スコア=${evaluation.finalScorePercent !== null ? evaluation.finalScorePercent.toFixed(4) : "-"}%` +
                // 2026-08-29追記: 複数の交点候補を並行処理すると、パス推移を
                // グローバル1個所に記録する方式では「最後に処理された候補」の
                // 値で上書きされ、本当に見たい（棄却された）候補自身の推移が
                // 別の（確定した）候補のもので上書きされてしまっていた
                // （実機診断で確認）。この候補自身のパス推移をここへ直接出す。
                (evaluation.refinementPassTrace && evaluation.refinementPassTrace.length > 0
                  ? ` [パス推移: ${evaluation.refinementPassTrace.map((trace) =>
                      `${trace.pass}:${trace.centerDistanceMeters.toFixed(1)}/${trace.radialRadiusMeters.toFixed(1)}` +
                      `→${trace.bestDistanceMeters !== null ? trace.bestDistanceMeters.toFixed(2) : "-"}` +
                      `@${trace.bestScorePercent !== null ? trace.bestScorePercent.toFixed(4) : "-"}%` +
                      `${trace.onEdge ? "(edge)" : ""}`
                    ).join(" ")}]`
                  : "")
              ).join(" | ")}）`
            : "");
      }),
    ];
    lines.push("完全経路トレース（時刻ms / stage / detail）:");
    // 2026-09-04追記: 以前はperCelestialBody[label].traceEventsだけを見て
    // いたが、これはその天体の計算が完了した時にしか書き込まれないため、
    // 計算がハングして完了しないケースでは何も表示されなかった
    // （「経過173秒・通信0回」の報告時、この節が空だった原因）。
    // liveTraceEventsはtrace()発生の都度リアルタイムに追記されるため、
    // ハング中でも「最後に何をしていたか」が見える。こちらを正として使う。
    if (diagnostics.liveTraceEvents.length > 0) {
      for (const event of diagnostics.liveTraceEvents) {
        lines.push(`  +${event.elapsedMs.toFixed(1)}ms [${event.celestialLabel}] ${event.stage}: ${event.detail}`);
      }
    } else {
      // liveTraceEvents導入前の古いキャッシュ済み診断オブジェクトを開いた
      // 場合のみ、従来のperCelestialBody側にフォールバックする。
      for (const [label, entry] of Object.entries(diagnostics.perCelestialBody)) {
        lines.push(`  [${label}]`);
        for (const event of entry.traceEvents) {
          lines.push(`    +${event.elapsedMs.toFixed(1)}ms ${event.stage}: ${event.detail}`);
        }
      }
    }

    // 2026-08-29追記: 「確定/棄却の結論そのものが現地確認と食い違う」
    // 報告を受け、推測での修正ではなく実データで原因を特定できるよう、
    // 粗探索段階（精密化前）の生の(距離, レイ高との差[m])サンプルを
    // そのまま添付する。符号が変わる（＝交点の兆候がある）箇所を目視で
    // 確認できるようにするための診断専用の情報で、探索結果には影響しない。
    const centerlineSamples = getLastCenterlineScanSamples();
    if (centerlineSamples && centerlineSamples.length > 0) {
      lines.push(
        "中心線一次探索（距離m:角距離°[方位差°,仰角差°]）:",
        centerlineSamples
          .map((sample) =>
            `${Math.round(sample.distanceMeters)}:${sample.angularScoreDegrees.toFixed(5)}` +
            `[${sample.azimuthErrorDegrees.toFixed(5)},${sample.altitudeErrorDegrees.toFixed(5)}]`
          )
          .join(" ")
      );
    }

    const physicsAudits = getLastTripodPhysicsAudits();
    if (physicsAudits.length > 0) {
      lines.push("物理経路監査（現在の三脚ピン＝実証基準点、探索結果には不使用）:");
      for (const audit of physicsAudits) {
        lines.push(
          `  ${audit.celestialLabel}: mode=${audit.calculationMode} date=${audit.dateIso}`,
          `    カメラ高=${audit.lensCenterHeightMeters.toFixed(3)}m`,
          `    観測点(lat,lon)=(${audit.referenceObserver.latitude.toFixed(8)},${audit.referenceObserver.longitude.toFixed(8)})` +
            ` legacy=${audit.referenceObserver.legacyHeightMeters.toFixed(3)}m` +
            ` ellipsoid=${audit.referenceObserver.ellipsoidalHeightMeters.toFixed(3)}m` +
            ` orthometric=${audit.referenceObserver.orthometricHeightMeters.toFixed(3)}m` +
            ` geoid=${audit.referenceObserver.geoidHeightMeters !== null ? audit.referenceObserver.geoidHeightMeters.toFixed(3) : "-"}m`,
          `    観測地表逆算: ellipsoid=${audit.referenceObserver.inferredGroundEllipsoidalHeightMeters.toFixed(3)}m` +
            ` orthometric=${audit.referenceObserver.inferredGroundOrthometricHeightMeters.toFixed(3)}m`,
          `    観測点ECEF=(${audit.referenceObserver.ecefX.toFixed(3)},${audit.referenceObserver.ecefY.toFixed(3)},${audit.referenceObserver.ecefZ.toFixed(3)})m`,
          `    被写体(lat,lon)=(${audit.subject.latitude.toFixed(8)},${audit.subject.longitude.toFixed(8)})` +
            ` legacy=${audit.subject.legacyHeightMeters.toFixed(3)}m` +
            ` ellipsoid=${audit.subject.ellipsoidalHeightMeters.toFixed(3)}m` +
            ` orthometric=${audit.subject.orthometricHeightMeters.toFixed(3)}m` +
            ` geoid=${audit.subject.geoidHeightMeters !== null ? audit.subject.geoidHeightMeters.toFixed(3) : "-"}m` +
            ` source=${audit.subject.heightSource ?? "-"}`,
          `    被写体ECEF=(${audit.subject.ecefX.toFixed(3)},${audit.subject.ecefY.toFixed(3)},${audit.subject.ecefZ.toFixed(3)})m`,
          `    距離: 測地線=${audit.line.geodesicDistanceMeters.toFixed(3)}m` +
            ` 斜距離=${audit.line.slantDistanceMeters.toFixed(3)}m bearing=${audit.line.bearingDegrees.toFixed(6)}°`,
          `    高さ差: ellipsoid=${audit.line.ellipsoidalHeightDifferenceMeters.toFixed(3)}m` +
            ` orthometric=${audit.line.orthometricHeightDifferenceMeters.toFixed(3)}m`,
          `    地球曲率診断: 球面落差=${audit.line.sphericalCurvatureDropMeters.toFixed(4)}m` +
            ` k=0.13有効落差=${audit.line.effectiveCurvatureDropK013Meters.toFixed(4)}m` +
            ` 地表屈折角=${audit.line.terrestrialRefractionCorrectionDegrees.toFixed(6)}°` +
            ` （ECEF幾何には曲率を追加適用しない）`,
          `    被写体仰角: geometric=${audit.subjectElevation.geometricDegrees.toFixed(6)}°` +
            ` apparent=${audit.subjectElevation.apparentDegrees.toFixed(6)}°` +
            ` terrestrialRefraction=${audit.subjectElevation.refractionCorrectionDegrees.toFixed(6)}°`,
          `    天体高度: geometric=${audit.celestialElevation.geometricDegrees !== null ? audit.celestialElevation.geometricDegrees.toFixed(6) : "-"}°` +
            ` apparent=${audit.celestialElevation.apparentDegrees.toFixed(6)}°` +
            ` astronomicalRefraction=${audit.celestialElevation.astronomicalRefractionCorrectionDegrees !== null ? audit.celestialElevation.astronomicalRefractionCorrectionDegrees.toFixed(6) : "-"}°` +
            ` azimuth=${audit.celestialElevation.azimuthDegrees.toFixed(6)}°`,
          `    中心線差: az=${audit.centerline.azimuthErrorDegrees.toFixed(6)}°` +
            ` alt=${audit.centerline.altitudeErrorDegrees.toFixed(6)}°` +
            ` 距離換算垂直差=${audit.centerline.equivalentVerticalErrorMeters.toFixed(3)}m`,
          `    気象: requested=${audit.weather.requestedMode ?? "-"}` +
            ` effective=${audit.weather.effectiveMode ?? "-"}` +
            ` source=${audit.weather.source ?? "-"}` +
            ` temp=${audit.weather.temperatureCelsius !== null ? audit.weather.temperatureCelsius.toFixed(2) : "-"}°C` +
            ` pressure=${audit.weather.surfacePressureHpa !== null ? audit.weather.surfacePressureHpa.toFixed(2) : "-"}hPa` +
            ` humidity=${audit.weather.relativeHumidityPercent !== null ? audit.weather.relativeHumidityPercent.toFixed(1) : "-"}%`
        );
      }
    }

    const coarseScanSamples = getLastCoarseScanSamples();
    if (coarseScanSamples && coarseScanSamples.length > 0) {
      lines.push(
        "粗探索の生データ（精密化前・距離昇順、距離m:レイ高との差m）:",
        coarseScanSamples
          .map((sample) => `${Math.round(sample.distanceMeters)}:${sample.heightErrorMeters.toFixed(1)}`)
          .join(" ")
      );
    }
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setTripodDiagnosticsCopyState("copied");
    } catch {
      setTripodDiagnosticsCopyState("failed");
    }
    window.setTimeout(() => setTripodDiagnosticsCopyState("idle"), 3_000);
  }, []);

  // 2026-08-29追記: 誤って「確定」扱いになった候補が端末の永続キャッシュへ
  // 保存され、以後の検索へ自己強化的に悪影響を与え続けることが実機で
  // 確認された（詳細はtripodCandidateSeedCache.tsのコメント参照）。この
  // 更新自体でも既存の永続seedは自動的に無効化されるが、念のため利用者
  // 自身の操作でも即座にリセットできるようにする。
  const [tripodSeedResetState, setTripodSeedResetState] =
    useState<"idle" | "done" | "failed">("idle");
  // 2026-08-29追記（「V11〜V20の変更を見直せば分かるだろ」というご指摘を
  // 受けて発見）: 「三脚候補の記憶をリセット」ボタンは端末の永続seed
  // キャッシュ（tripodCandidateSeedCache.ts、IndexedDB）だけを消去して
  // いたが、V11の設計は「現セッションの直前確定候補が存在する場合は、
  // そちらを永続seedより優先する」ことを明記しており、実際に
  // tripodCandidatesRef.current（前回の確定候補、誤った候補も含む）が
  // preferredDistancesByIdとして毎回優先的に使われ続けていた。永続層だけ
  // 消しても、この優先度がより高いセッション内の記憶は残ったままだった
  // ため、リセットが不完全だった。
  // また、リセットボタンは検索を再実行するトリガー
  // （tripodCandidateRetrySequence、「検索」ボタンや通知の「再試行」と
  // 同じ仕組み）を何も更新していなかったため、リセット後に表示される
  // 内容は「たまたま最後に完了していた検索結果」のままで、リセットが
  // 反映された新しい検索が自動的には走らなかった。
  const handleResetTripodSeedCache = useCallback(async () => {
    try {
      await clearPersistentTripodSeeds();
      tripodCandidatesRef.current = [];
      lastConfirmedTripodCandidatesRef.current = [];
      lastConfirmedTripodSubjectRef.current = null;
      tripodHintSubjectRef.current = null;
      setTripodCandidates([]);
      setTripodCandidateRetrySequence((current) => current + 1);
      setTripodSeedResetState("done");
    } catch {
      setTripodSeedResetState("failed");
    }
    window.setTimeout(() => setTripodSeedResetState("idle"), 3_000);
  }, []);

  const [dateTimeLocal, setDateTimeLocal] = useState(
    loadCelestialDateTime
  );
  const [timelineInteracting, setTimelineInteracting] = useState(false);
  // 時間軸を操作中（ドラッグ中）だけ天体オーバーレイに掛ける透明度。
  // 静止時は3D静止画側に建物への隠れ方まで焼き込むため、この値は使わない。
  const [celestialDragOpacity, setCelestialDragOpacity] = useState(0.55);
  const mapCenterRef = useRef(mapCenter);
  const mapDisplayModeRef = useRef(mapDisplayMode);
  const dateTimeLocalRef = useRef(dateTimeLocal);
  const timeZoneRef = useRef(timeZone);
  mapCenterRef.current = mapCenter;
  mapDisplayModeRef.current = mapDisplayMode;
  dateTimeLocalRef.current = dateTimeLocal;
  timeZoneRef.current = timeZone;
  // 関数宣言はfunction文としてホイストされるため、テキスト上の定義位置に
  // 関わらずこの時点で当該レンダーの最新版を参照できる。
  placeForegroundAtCoordinatesRef.current = placeForegroundAtCoordinates;
  placeTripodFromMapTapRef.current = placeTripodFromMapTap;

  useEffect(
    () => subscribeUserNotices((notice) => showUserNotice(notice)),
    [showUserNotice]
  );

  useEffect(() => {
    if (!userNotice) return;
    const timeout = window.setTimeout(
      () => setUserNotice((current) =>
        current?.id === userNotice.id ? null : current
      ),
      userNotice.actionLabel ? 20_000 : userNotice.tone === "error" ? 14_000 : 9_000
    );
    return () => window.clearTimeout(timeout);
  }, [userNotice]);

  useEffect(() => {
    // 起動時は必ずプレビュー＋マップのメイン画面を表示する。
    // 保存済みのスポット検索ジョブは維持し、検索画面を手動で開いた際に再開できる。
    setSpotSearchOpen(false);
    setArCameraOpen(false);
    setArSearchTripod(null);
    setArSearchCameraSettings(null);
    setArSearchAspectRatio(null);
    setProjectSaveTripodOverride(null);
    setCelestialTransitSearchOpen(false);
    setSavedPlansOpen(false);
    setCalendarOpen(false);
    setMoonAgeCalendarOpen(false);
    setProjectSaveOpen(false);

    const showMainScreenAfterPageRestore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setSpotSearchOpen(false);
      setArCameraOpen(false);
      setArSearchTripod(null);
      setArSearchCameraSettings(null);
      setArSearchAspectRatio(null);
      setProjectSaveTripodOverride(null);
      setCelestialTransitSearchOpen(false);
      setSavedPlansOpen(false);
      setCalendarOpen(false);
      setMoonAgeCalendarOpen(false);
      setProjectSaveOpen(false);
    };

    window.addEventListener("pageshow", showMainScreenAfterPageRestore);
    return () => window.removeEventListener("pageshow", showMainScreenAfterPageRestore);
  }, []);

  useEffect(() => () => {
    if (currentLocationMessageTimerRef.current !== null) {
      window.clearTimeout(currentLocationMessageTimerRef.current);
    }
  }, []);

  const previewAspectRatio =
    previewFrameMode === "landscape-3-2"
      ? 3 / 2
      : previewFrameMode === "portrait-3-2"
        ? 2 / 3
        : previewViewportAspectRatio;

  const previewMeasureDistanceMeters = useMemo(() => {
    if (previewMeasurePoints.length < 2 || !tripodPoint || !subjectPoint) return null;
    const [pointA, pointB] = previewMeasurePoints;
    try {
      return measurePreviewDistanceMeters(
        tripodPoint,
        subjectPoint,
        cameraSettings,
        previewAspectRatio,
        calculationMode,
        previewViewCorrection,
        pointA,
        pointB
      ).distanceMeters;
    } catch (error) {
      console.warn("プレビュー計測の距離を算出できませんでした", error);
      return null;
    }
  }, [
    previewMeasurePoints,
    tripodPoint,
    subjectPoint,
    cameraSettings,
    previewAspectRatio,
    calculationMode,
    previewViewCorrection,
  ]);

  function handlePreviewMeasureTap(xPercent: number, yPercent: number): void {
    setPreviewMeasurePoints((current) =>
      current.length >= 2 ? [{ xPercent, yPercent }] : [...current, { xPercent, yPercent }]
    );
  }

  async function handlePreviewSubjectTap(xPercent: number, yPercent: number): Promise<void> {
    const viewer = mapViewerRef.current;
    const previewCanvas = previewCanvasRef.current;
    if (
      !viewer ||
      viewer.isDestroyed() ||
      !previewCanvas ||
      !tripodPoint ||
      !subjectPoint
    ) {
      setSearchMessage("三脚ピンと被写体周辺位置を設定し、3Dプレビューの読込完了後に指定してください");
      return;
    }

    setSearchMessage("プレビューの3D表面位置を取得しています…");
    const pick = () => Promise.resolve(pickTripodPreviewSurface(
      viewer,
      previewCanvas,
      tripodPoint,
      subjectPoint,
      cameraSettings,
      calculationMode,
      previewViewCorrection,
      xPercent,
      yPercent
    ));
    const scheduled = previewRenderQueueRef.current.then(pick, pick);
    previewRenderQueueRef.current = scheduled.then(() => undefined, () => undefined);

    try {
      const position = await scheduled;
      if (!position) {
        // 2026-09-02追記: pickSceneSurfacePosition失敗の原因は主に2通り
        // あるが、従来は同じ文言で区別がつかなかった。
        // (a) viewer.scene.pickPositionSupportedがfalse
        //     → 端末・ブラウザのWebGL機能に依存する制約で、何度タップし
        //       直しても解決しない。
        // (b) その瞬間、タップした画面位置に3Dタイル・地形がまだ読み込ま
        //     れていない → 少し待って再指定すれば直る可能性がある。
        // 「もう一度お試しください」という同じ文言では、(a)の場合に
        // ユーザーが無意味な再試行を繰り返すことになるため分ける。
        if (viewer.isDestroyed() || !viewer.scene.pickPositionSupported) {
          setSearchMessage(
            "この端末・ブラウザでは3D表面のタップ指定に対応していません（WebGLの機能制約）。地図タップまたはスポット検索で被写体を指定してください"
          );
        } else {
          setSearchMessage("タップ位置の3D座標を取得できませんでした。少し待ってから、建物・山頂・地形が見える位置でもう一度指定してください");
        }
        return;
      }
      const point = await setSubjectPinFromExplicit3dPick(
        viewer,
        position,
        "プレビュー3D指定地点"
      );
      commitManuallyPlacedSubject(point);
      setMapCenter({ latitude: point.latitude, longitude: point.longitude });
      setPreviewSubjectPicking(false);
      setSearchMessage(
        `正式な被写体3D位置を登録しました：${point.latitude.toFixed(6)}, ${point.longitude.toFixed(6)}`
      );
    } catch (error) {
      console.warn("プレビューから被写体3D位置を取得できませんでした", error);
      setSearchMessage("被写体の3D表面高度を確定できませんでした。通信状態を確認して再指定してください");
    }
  }

  const previewImagingFrameStyle = useMemo(() => {
    if (previewFrameMode === "screen") {
      return { width: "100%", height: "100%" };
    }
    if (previewViewportAspectRatio > previewAspectRatio) {
      return {
        width: `${(previewAspectRatio / previewViewportAspectRatio) * 100}%`,
        height: "100%",
      };
    }
    return {
      width: "100%",
      height: `${(previewViewportAspectRatio / previewAspectRatio) * 100}%`,
    };
  }, [previewAspectRatio, previewFrameMode, previewViewportAspectRatio]);

  const selectedDate = useMemo(
    () => dateFromZonedDateTimeLocal(dateTimeLocal, timeZone),
    [dateTimeLocal, timeZone]
  );
  const selectedDateText = dateTimeLocal.slice(0, 10);
  const selectedDayStart = useMemo(
    () =>
      dateFromZonedDateTimeLocal(
        `${selectedDateText}T00:00`,
        timeZone
      ),
    [selectedDateText, timeZone]
  );
  const selectedDayEnd = useMemo(() => {
    const serial = daySerialFromDateText(selectedDateText);
    return dateFromZonedDateTimeLocal(
      `${dateTextFromDaySerial(serial + 1)}T00:00`,
      timeZone
    );
  }, [selectedDateText, timeZone]);

  const metrics = useMemo(() => {
    if (!subjectPoint || !tripodPoint) {
      return null;
    }

    return calculateKarneyLineMetrics(tripodPoint, subjectPoint);
  }, [subjectPoint, tripodPoint]);

  const previewReady = Boolean(
    mapReady && subjectPoint && tripodPoint
  );

  const foregroundOverlapsSubjectPin = useMemo(() => {
    if (!foregroundObject?.enabled || !subjectPoint) return false;
    try {
      return calculateKarneySurfaceDistanceMeters(
        {
          latitude: foregroundObject.latitude,
          longitude: foregroundObject.longitude,
        },
        subjectPoint
      ) <= 0.5;
    } catch {
      return false;
    }
  }, [foregroundObject, subjectPoint]);

  const previewSubjectPinScreenPoint = useMemo(() => {
    if (!previewReady || !tripodPoint || !subjectPoint) return null;
    try {
      const projected = projectSubjectPinToPreview(
        tripodPoint,
        subjectPoint,
        cameraSettings,
        previewAspectRatio,
        calculationMode,
        previewViewCorrection
      );
      if (
        !projected.inFront ||
        !Number.isFinite(projected.xPercent) ||
        !Number.isFinite(projected.yPercent) ||
        projected.xPercent < -20 ||
        projected.xPercent > 120 ||
        projected.yPercent < -20 ||
        projected.yPercent > 120
      ) {
        return null;
      }
      return projected;
    } catch (error) {
      console.warn("被写体ピンをプレビューへ投影できませんでした", error);
      return null;
    }
  }, [
    previewReady,
    tripodPoint,
    subjectPoint,
    cameraSettings,
    previewAspectRatio,
    calculationMode,
    previewViewCorrection,
  ]);

  const celestialPoints = useMemo(() => {
    if (!tripodPoint || !subjectPoint) {
      return [];
    }

    if (Number.isNaN(selectedDate.getTime())) {
      return [];
    }

    return calculateCelestialScreenPoints(
      selectedDate,
      tripodPoint,
      subjectPoint,
      cameraSettings,
      previewAspectRatio,
      calculationMode,
      previewViewCorrection,
      previewRefractionWeather
    );
  }, [
    selectedDate,
    tripodPoint,
    subjectPoint,
    cameraSettings,
    previewAspectRatio,
    calculationMode,
    previewViewCorrection,
    previewRefractionWeather,
  ]);

  const celestialOcclusionDirections = useMemo(
    () => {
      if (
        !tripodPoint ||
        !subjectPoint ||
        Number.isNaN(selectedDate.getTime())
      ) {
        return [];
      }
      const observerAtLens = {
        ...tripodPoint,
        height: tripodPoint.height + cameraSettings.lensCenterHeightMeters,
      };
      return (["sun", "moon", "milkyWay", "polaris"] as const).map((id) => {
        const horizontal = calculateCelestialHorizontalCoordinates(
          id,
          selectedDate,
          observerAtLens,
          calculationMode,
          previewRefractionWeather
        );
        return {
          id,
          ...horizontal,
          // 2026-09-02追記（明示指示により）: 地形遮蔽判定を、天体中心
          // 1点だけの二値から、視直径を考慮した円盤の可視面積割合
          // （5%以上見えていれば表示）へ変更するために追加。
          angularDiameterDegrees: celestialVerticalAngularDiameterDegreesForId(
            id,
            selectedDate,
            observerAtLens,
            horizontal.geometricAltitudeDegrees ?? horizontal.altitudeDegrees,
            calculationMode,
            previewRefractionWeather
          ),
        };
      });
    },
    // 焦点距離・画角・構図補正は水平座標を変えないため依存させない。
    [
      tripodPoint,
      subjectPoint,
      selectedDate,
      cameraSettings.lensCenterHeightMeters,
      calculationMode,
      previewRefractionWeather,
    ]
  );

  useEffect(() => {
    // 遮蔽キャッシュは観測地点・日時・大気条件が変わった場合だけ無効化する。
    // 焦点距離・画角・構図補正は天体の方位高度を変えないため対象外。
    invalidateCelestialOcclusionCaches(mapViewerRef.current ?? undefined);
    setCelestialOcclusion({});
    setMilkyWayLineOfSight({});
  }, [
    tripodPoint,
    selectedDate,
    cameraSettings.lensCenterHeightMeters,
    previewRefractionWeather,
    mapReady,
  ]);

  const milkyWayPath = useMemo(() => {
    if (!tripodPoint || !subjectPoint) {
      return [];
    }

    if (Number.isNaN(selectedDate.getTime())) {
      return [];
    }
    // 連続スクロール中も点表示へ落とさず、粗い銀河面帯を維持する。
    // 停止後は5°刻みへ戻し、形状を精密化する。
    return calculateMilkyWayScreenPath(
      selectedDate,
      tripodPoint,
      subjectPoint,
      cameraSettings,
      previewAspectRatio,
      calculationMode,
      previewViewCorrection,
      timelineInteracting ? 20 : 5,
      previewRefractionWeather
    );
  }, [
    selectedDate,
    tripodPoint,
    subjectPoint,
    cameraSettings,
    previewAspectRatio,
    calculationMode,
    previewViewCorrection,
    timelineInteracting,
    previewRefractionWeather,
  ]);

  const visibleMilkyWayPath = useMemo(
    () => milkyWayPath.map((point, index) => ({
      ...point,
      lineOfSightVisible: milkyWayLineOfSight[index],
    })),
    [milkyWayLineOfSight, milkyWayPath]
  );

  const celestialTracks = useMemo(() => {
    if (!tripodPoint || !subjectPoint) return [];
    if (
      Number.isNaN(selectedDayStart.getTime()) ||
      Number.isNaN(selectedDayEnd.getTime())
    ) return [];
    return calculateCelestialScreenTracks(
      tripodPoint,
      subjectPoint,
      cameraSettings,
      previewAspectRatio,
      calculationMode,
      selectedDayStart,
      selectedDayEnd,
      timeZone,
      previewViewCorrection,
      previewRefractionWeather
    );
  }, [
    selectedDayStart,
    selectedDayEnd,
    tripodPoint,
    subjectPoint,
    cameraSettings,
    previewAspectRatio,
    calculationMode,
    timeZone,
    previewViewCorrection,
    previewRefractionWeather,
  ]);

  // 月齢カレンダー: 各日の月の出の時刻を表示し、選んだ日の月の出へ移動する。
  // 2026-10-09変更:
  //   - 月の出を求める地点は「カレンダーを開いた時に地図で表示していた場所」（地図の中心）。
  //     以前は三脚（無ければ被写体）の位置だった。
  //   - 日付を押しただけでは移動しない。選んでから「この日の月の出へ移動」で移動する。
  // 求め方はタイムラインの「月出」と同じ（その日の0時〜翌0時で最初に昇る時刻）。
  // カレンダーの表示と移動先で同じ関数・同じ入力を使う（findMoonriseOnDate）。
  // 約1か月に1日ある「月の出が無い日」は、日付だけ移動して時刻は変えず、理由を通知する。
  const [moonCalendarLocation, setMoonCalendarLocation] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const moonCalendarMoonriseInput = useMemo<MoonriseInput>(() => ({
    location: moonCalendarLocation
      ? { ...moonCalendarLocation, height: 0, label: "地図の表示位置" }
      : null,
    timeZone,
    calculationMode,
    refractionWeather: previewRefractionWeather,
  }), [moonCalendarLocation, timeZone, calculationMode, previewRefractionWeather]);
  const moonCalendarJumpInputRef = useRef<{ moonrise: MoonriseInput; dateTimeLocal: string } | null>(null);
  useEffect(() => {
    moonCalendarJumpInputRef.current = { moonrise: moonCalendarMoonriseInput, dateTimeLocal };
  }, [moonCalendarMoonriseInput, dateTimeLocal]);
  function openMoonAgeCalendar(): void {
    // 3D表示中は画面中央に見えている地点、2D表示中は地図の中心。
    const viewer = mapViewerRef.current;
    const center = mapDisplayMode === "3d" && viewer && !viewer.isDestroyed()
      ? get3dMapCenter(viewer) ?? mapCenterRef.current
      : mapCenterRef.current;
    setMoonCalendarLocation(center
      ? { latitude: center.latitude, longitude: center.longitude }
      : null);
    setMoonAgeCalendarOpen(true);
  }
  const handleMoonCalendarJump = useCallback((dateKey: string) => {
    const input = moonCalendarJumpInputRef.current;
    if (!input || !isDateKey(dateKey)) return;
    const moonrise = findMoonriseOnDate(input.moonrise, dateKey);
    if (moonrise) {
      setDateTimeLocal(zonedDateTimeLocalFromDate(moonrise, input.moonrise.timeZone));
    } else {
      const currentTime = input.dateTimeLocal.slice(11, 16) || "00:00";
      setDateTimeLocal(`${dateKey}T${currentTime}`);
      showUserNotice({
        key: "moon-calendar-jump",
        tone: "warning",
        message: input.moonrise.location
          ? `${dateKey.replaceAll("-", "/")}は月の出がありません（月が昇るのは前後の日です）。日付だけ移動しました。`
          : "地図の表示位置を取得できないため月の出を計算できません。日付だけ移動しました。",
      });
    }
    setMoonAgeCalendarOpen(false);
  }, [showUserNotice]);

  // 2026-10-05追記: 上部プレビューに描く「天体が通る線」。選択日の24時間に加え、
  // 深夜に昇る天体（例: 23:39の月出）でも線が0:00で途切れないよう、前後12時間ずつ
  // 延長して計算する。延長範囲に入る前日・翌日の通過は、下の
  // previewCelestialTracksForNow で取り除く（線が2本にならないようにする）。2D地図側のcelestialTracks（選択日のみ）は変更しない。
  const previewCelestialTracks = useMemo(() => {
    if (!tripodPoint || !subjectPoint) return [];
    if (
      Number.isNaN(selectedDayStart.getTime()) ||
      Number.isNaN(selectedDayEnd.getTime())
    ) return [];
    return calculateCelestialScreenTracks(
      tripodPoint,
      subjectPoint,
      cameraSettings,
      previewAspectRatio,
      calculationMode,
      new Date(selectedDayStart.getTime() - PREVIEW_TRACK_EXTENSION_MS),
      new Date(selectedDayEnd.getTime() + PREVIEW_TRACK_EXTENSION_MS),
      timeZone,
      previewViewCorrection,
      previewRefractionWeather
    );
  }, [
    selectedDayStart,
    selectedDayEnd,
    tripodPoint,
    subjectPoint,
    cameraSettings,
    previewAspectRatio,
    calculationMode,
    timeZone,
    previewViewCorrection,
    previewRefractionWeather,
  ]);

  const selectedTimestamp = selectedDate.getTime();
  const previewCelestialTracksForNow = useMemo(
    () => previewCelestialTracks.map((track) => selectCelestialTrackPass(track, selectedTimestamp)),
    [previewCelestialTracks, selectedTimestamp]
  );

  useEffect(() => {
    // 被写体ピンを新しく置いた直後は、モバイルのpointer/touch終了イベントが
    // 取りこぼされていても候補計算を再開できるよう、時間操作中フラグを解除する。
    // これにより、被写体確定時点の天体位置から三脚候補点を必ず再計算する。
    if (subjectPoint) setTimelineInteracting(false);
  }, [subjectPoint]);

  const tripodCandidateSourcePoints = useMemo(() => {
    // 三脚ピンがまだ無い段階でも、被写体ピン地点を初期観測地点として
    // 各天体の方位・高度を作り、三脚候補計算を開始できるようにする。
    // calculateTripodCandidates() 内で候補地点を反復更新するため、
    // 実際の候補位置における天体位置へ収束する。
    if (celestialPoints.length > 0) return celestialPoints;
    if (!subjectPoint || Number.isNaN(selectedDate.getTime())) return [];

    const definitions = [
      { id: "sun" as const, label: "太陽" },
      { id: "moon" as const, label: "月" },
      { id: "milkyWay" as const, label: "天の川" },
      { id: "polaris" as const, label: "北極星" },
    ];
    // カメラ高はUIの任意設定値を唯一の基準にする。heightだけを加算すると
    // ellipsoidal/orthometricHeightMeters が古い地表高のまま残り、天体計算と
    // ECEF/DEM計算で観測点高が分裂するため、共通helperで全高さ基準を同時更新する。
    const initialObserver = withLensCenterHeight(
      subjectPoint,
      cameraSettings.lensCenterHeightMeters,
      "三脚候補初期天体観測点"
    );

    return definitions.map(({ id, label }) => ({
      id,
      label,
      ...calculateCelestialHorizontalCoordinates(
        id,
        selectedDate,
        initialObserver,
        calculationMode,
        previewRefractionWeather
      ),
      xPercent: 50,
      yPercent: 50,
      inFront: true,
      visibleInFrame: false,
    }));
  }, [
    celestialPoints,
    subjectPoint,
    selectedDate,
    cameraSettings.lensCenterHeightMeters,
    calculationMode,
    previewRefractionWeather,
  ]);

  useEffect(() => {
    const controller = new AbortController();

    const weatherReferencePoint = tripodPoint ?? subjectPoint;
    if (
      precisionSettings.refractionCorrectionMode !== "auto"
      || !weatherReferencePoint
      || Number.isNaN(selectedDayStart.getTime())
      || Number.isNaN(selectedDayEnd.getTime())
    ) {
      setPreviewRefractionWeather(undefined);
      return () => controller.abort();
    }

    // Phase4-4: プレビュー、軌跡、遮蔽計算は同じ気象コンテキストを共有する。
    // 三脚ピン未設置時は被写体地点を初期気象地点として使い、三脚候補確定後は
    // calculateTripodCandidates() 内で候補地点の気象へ再解決して再収束する。
    // 選択日時そのものを「現在時刻」と誤認せず、実時刻を基準に予報/平年値を選ぶ。
    void prepareRefractionWeatherContext({
      accuracyMode: precisionSettings.accuracyMode,
      mode: precisionSettings.refractionCorrectionMode,
      point: weatherReferencePoint,
      searchStart: selectedDayStart,
      searchEnd: selectedDayEnd,
      now: new Date(),
      signal: controller.signal,
    }).then((context) => {
      if (controller.signal.aborted) return;
      if (context.effectiveMode !== "weather") {
        setPreviewRefractionWeather(undefined);
        publishUserNotice({
          key: "preview-weather-unavailable",
          tone: "warning",
          message: "気象データを取得できませんでした。標準大気モデルで表示します。",
        });
        return;
      }
      setPreviewRefractionWeather(context);
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return;
      if (isAbortError(error)) return;
      setPreviewRefractionWeather(undefined);
      publishUserNotice({
        key: "preview-weather-error",
        tone: "warning",
        message: "気象データの取得に失敗しました。",
      });
    });

    return () => controller.abort();
  }, [
    precisionSettings.accuracyMode,
    precisionSettings.refractionCorrectionMode,
    tripodPoint,
    subjectPoint,
    selectedDayStart,
    selectedDayEnd,
  ]);

  const resolveTripodCandidateRefractionWeather = useCallback(
    async (point: GroundPoint, signal?: AbortSignal): Promise<RefractionWeatherContext | undefined> => {
      if (precisionSettings.refractionCorrectionMode !== "auto") {
        return previewRefractionWeather;
      }
      const localController = signal ? undefined : new AbortController();
      const resolvedSignal = signal ?? localController!.signal;
      const context = await prepareRefractionWeatherContext({
        accuracyMode: precisionSettings.accuracyMode,
        mode: precisionSettings.refractionCorrectionMode,
        point,
        searchStart: selectedDayStart,
        searchEnd: selectedDayEnd,
        now: new Date(),
        signal: resolvedSignal,
      });
      return context;
    },
    [
      precisionSettings.accuracyMode,
      precisionSettings.refractionCorrectionMode,
      previewRefractionWeather,
      selectedDayStart,
      selectedDayEnd,
    ]
  );

  const tripodSearchBaseLines = useMemo(
    () => buildTripodSearchBaseLines(
      subjectPoint,
      tripodCandidateSourcePoints,
      celestialVisibility
    ),
    [subjectPoint, tripodCandidateSourcePoints, celestialVisibility]
  );

  // 目安の三脚候補線の高さ基準（三脚を立てる地面とみなす楕円体高）。
  // 2026-10-08修正: 以前は三脚ピンの地表高だけを基準にしていた。三脚ピンが被写体ピンと
  // 同じくらいの高さの場所（離れた丘の上など）にあると、視線がその高さまで降りてこず、
  // 全時刻が検索上限の円周に並んでいた。優先順に複数の基準を用意し、
  // 実際に交点ができる最初の高さを使う（buildTripodCandidateRiseSetArc）。
  //   1. DEM等で解決した被写体直下の地表
  //   2. 地表被写体自身、または屋根高から確認済み構造物高を引いた地表
  //   3. 現在の三脚ピンの地表
  // この線は「地面を平らと仮定した目安の線」。断面データがある地点では、下の
  // 「標高を加味した三脚候補線」が代わりに表示される。
  const subjectLatitude = subjectPoint?.latitude ?? null;
  const subjectLongitude = subjectPoint?.longitude ?? null;
  // ellipsoidalHeightMeters が null の場合は「取得を試みたが得られなかった」。
  // 取得が済む（成否どちらでも）まで目安の線は描かない。先に別の高さ基準で線を出して
  // おき、地表高が届いた時点で描き直す、という動きをさせないため。
  const [subjectGroundHeight, setSubjectGroundHeight] = useState<{
    key: string;
    ellipsoidalHeightMeters: number | null;
  } | null>(null);
  const subjectGroundKey = subjectLatitude !== null && subjectLongitude !== null
    ? `${subjectLatitude.toFixed(6)},${subjectLongitude.toFixed(6)}`
    : "";
  useEffect(() => {
    if (!subjectGroundKey || subjectLatitude === null || subjectLongitude === null) return;
    let cancelled = false;
    // 地表高の取得が長引いても線を出せるよう、一定時間で「得られなかった」扱いにする。
    // その後に届いた値では線を描き直さない（高さ基準は固定済み）。
    const settleTimer = window.setTimeout(() => {
      if (!cancelled) {
        setSubjectGroundHeight((current) => current?.key === subjectGroundKey
          ? current
          : { key: subjectGroundKey, ellipsoidalHeightMeters: null });
      }
    }, 6_000);
    void resolveGroundPoint(subjectLatitude, subjectLongitude, "被写体直下の地表")
      .then((ground) => {
        if (!cancelled) {
          window.clearTimeout(settleTimer);
          setSubjectGroundHeight({
            key: subjectGroundKey,
            ellipsoidalHeightMeters: Math.round(ellipsoidalHeightMeters(ground) * 10) / 10,
          });
        }
      })
      .catch(() => {
        // 取得できない場合は、被写体属性から導ける地表または三脚ピンを使う。
        if (!cancelled) {
          window.clearTimeout(settleTimer);
          setSubjectGroundHeight((current) => current?.key === subjectGroundKey
            ? current
            : { key: subjectGroundKey, ellipsoidalHeightMeters: null });
        }
      });
    return () => { cancelled = true; window.clearTimeout(settleTimer); };
  }, [subjectGroundKey, subjectLatitude, subjectLongitude]);
  const subjectGroundSettled = Boolean(subjectGroundKey) && subjectGroundHeight?.key === subjectGroundKey;
  const subjectGroundEllipsoidalHeight = subjectGroundHeight?.key === subjectGroundKey
    ? subjectGroundHeight.ellipsoidalHeightMeters
    : null;
  // 2026-10-08修正: 目安の線の高さ基準は、被写体ごとに最初に決めた値で固定する。
  // 以前は三脚ピンを動かすたび（山のように被写体自体が地表にある場合）や、表示中の
  // 時刻の確定候補が入れ替わるたびに基準が変わり、線全体が動いていた。
  // 被写体の位置が変わった時だけ決め直す。
  const frozenArcReferenceRef = useRef<{ key: string; heights: number[] } | null>(null);
  const tripodCandidateArcReferenceGroundHeights = useMemo(() => {
    if (frozenArcReferenceRef.current?.key === subjectGroundKey) {
      return frozenArcReferenceRef.current.heights;
    }
    const heights = resolveTripodCandidateArcReferenceGroundHeights({
      subject: subjectPoint,
      resolvedSubjectGroundEllipsoidalHeightMeters: subjectGroundEllipsoidalHeight,
      tripod: tripodPoint,
    });
    // 正しい楕円体地表高が1つも無い場合は、誤った高さで線を作らない。
    // 後から地表解決または三脚配置が完了すると、このmemoが再評価される。
    if (heights.length === 0) return null;
    if (subjectGroundSettled) frozenArcReferenceRef.current = { key: subjectGroundKey, heights };
    return heights;
  }, [
    subjectGroundSettled,
    subjectGroundKey,
    subjectGroundEllipsoidalHeight,
    subjectPoint,
    tripodPoint,
  ]);

  // 2026-10-09: 表示中の時刻が属する回の線を出す。
  // 選択日の0時にすでに空に出ている回（前日に昇った月など）が沈む時刻を天体ごとに求め、
  // 表示中の時刻がそれより前なら、その回の線にする。回が切り替わる時だけ文字列が変わる
  // ので、時刻を動かすたびに線を計算し直すことはない。
  const carryOverPassEndTimes = useMemo(() => {
    const ends: Partial<Record<RiseSetCandidateBodyId, number>> = {};
    if (!subjectPoint) return ends;
    for (const id of ["sun", "moon", "milkyWay"] as RiseSetCandidateBodyId[]) {
      const carryOver = findCarryOverRiseSetPass({
        id,
        subject: subjectPoint,
        dayStart: selectedDayStart,
        lensCenterHeightMeters: cameraSettings.lensCenterHeightMeters,
        calculationMode,
        refractionWeather: previewRefractionWeather,
      });
      if (carryOver) ends[id] = carryOver.setAt.getTime();
    }
    return ends;
  }, [
    subjectPoint,
    selectedDayStart,
    cameraSettings.lensCenterHeightMeters,
    calculationMode,
    previewRefractionWeather,
  ]);
  const selectedTimeForArcPass = selectedDate.getTime();
  const arcPassKey = (["sun", "moon", "milkyWay"] as RiseSetCandidateBodyId[])
    .map((id) => {
      const end = carryOverPassEndTimes[id];
      return end !== undefined && selectedTimeForArcPass <= end ? "carryOver" : "day";
    })
    .join(",");
  const arcPassFor = useCallback((id: RiseSetCandidateBodyId): RiseSetArcPass => {
    const index = ["sun", "moon", "milkyWay"].indexOf(id);
    return arcPassKey.split(",")[index] === "carryOver" ? "carryOver" : "day";
  }, [arcPassKey]);

  // 目安の線（三脚を立てる地面の高さを1つに仮定した線）。確定候補は参照しない。
  const tripodCandidateRiseSetBaseArcs = useMemo(() => {
    if (!subjectPoint || !tripodCandidateArcReferenceGroundHeights) return [];
    const ids: RiseSetCandidateBodyId[] = ["sun", "moon", "milkyWay"];
    const maxDistanceMeters = registeredProfileCoverageDistanceMeters(
      subjectPoint.latitude,
      subjectPoint.longitude,
      precisionSettings.tripodSearchMaxDistanceMeters
    );
    return ids.flatMap((id) => {
      if (!celestialVisibility[id]) return [];
      const arc = buildTripodCandidateRiseSetArc({
        id,
        subject: subjectPoint,
        dayStart: selectedDayStart,
        dayEnd: selectedDayEnd,
        lensCenterHeightMeters: cameraSettings.lensCenterHeightMeters,
        calculationMode,
        maxDistanceMeters,
        refractionWeather: previewRefractionWeather,
        pass: arcPassFor(id),
        sampleMinutes: 2,
        referenceGroundEllipsoidalHeightMeters: tripodCandidateArcReferenceGroundHeights,
      });
      return arc ? [arc] : [];
    });
  }, [
    subjectPoint,
    celestialVisibility,
    selectedDayStart,
    selectedDayEnd,
    cameraSettings.lensCenterHeightMeters,
    calculationMode,
    precisionSettings.tripodSearchMaxDistanceMeters,
    previewRefractionWeather,
    tripodCandidateArcReferenceGroundHeights,
    arcPassFor,
  ]);

  // 断面から計算した交点を先行表示し、精密探索で確認した区間を実線にする。
  const subjectIdForTerrain = subjectPoint ? idFor(subjectPoint) : "";
  const terrainSectionRevision = useMemo(() => {
    const record = downloadedSpotData.find((item) => item.subjectId === subjectIdForTerrain);
    return record ? `${record.status}:${record.profilePoints}:${record.downloadedAtIso}` : "none";
  }, [downloadedSpotData, subjectIdForTerrain]);
  const terrainArcRequest = useMemo(() => {
    if (!subjectPoint) return null;
    const priorityId = (["sun", "moon", "milkyWay"] as RiseSetCandidateBodyId[])
      .find((id) => celestialVisibility[id]) ?? null;
    const ids = prioritizedRiseSetCandidateBodyIds(priorityId);
    if (ids.length === 0) return null;
    const maxDistanceMeters = registeredProfileCoverageDistanceMeters(
      subjectPoint.latitude,
      subjectPoint.longitude,
      precisionSettings.tripodSearchMaxDistanceMeters
    );
    return {
      subject: subjectPoint,
      priorityId,
      ids,
      dayStart: selectedDayStart,
      dayEnd: selectedDayEnd,
      lensCenterHeightMeters: cameraSettings.lensCenterHeightMeters,
      calculationMode,
      maxDistanceMeters,
      refractionWeather: previewRefractionWeather,
      accuracyMode: precisionSettings.accuracyMode,
      refractionMode: precisionSettings.refractionCorrectionMode,
      revision: terrainSectionRevision,
      passKey: (["sun", "moon", "milkyWay"] as RiseSetCandidateBodyId[])
        .map((id) => `${id}:${arcPassFor(id)}`)
        .join(","),
      passes: Object.fromEntries(ids.map((id) => [id, arcPassFor(id)])) as Partial<Record<RiseSetCandidateBodyId, RiseSetArcPass>>,
      // 断面が得られる見込みがあるか（通信・保存領域を読まずに判定できる範囲）。
      expectsTerrain: terrainSectionSourcesFor(subjectPoint).length > 0,
    };
  }, [
    subjectPoint,
    celestialVisibility,
    selectedDayStart,
    selectedDayEnd,
    cameraSettings.lensCenterHeightMeters,
    calculationMode,
    precisionSettings.tripodSearchMaxDistanceMeters,
    precisionSettings.accuracyMode,
    precisionSettings.refractionCorrectionMode,
    previewRefractionWeather,
    terrainSectionRevision,
    arcPassFor,
  ]);
  const terrainArcProjectContextKey = useMemo(() => terrainArcRequest
    ? projectTerrainArcContextKey(terrainArcRequest)
    : null, [terrainArcRequest]);
  const terrainArcFocusRef = useRef(selectedDate.getTime());
  terrainArcFocusRef.current = selectedDate.getTime();
  const foregroundTripodStatusRef = useRef(tripodCandidateCalculationStatus);
  foregroundTripodStatusRef.current = tripodCandidateCalculationStatus;
  const verifiedArcPointsRef = useRef<{
    contextKey: string;
    byBody: Map<RiseSetCandidateBodyId, Map<number, TripodCandidate>>;
    directSections: Map<number, TerrainSection>;
  } | null>(null);
  type TerrainArcCalculationResult = {
    request: NonNullable<typeof terrainArcRequest>;
    arcs: Partial<Record<RiseSetCandidateBodyId, TripodCandidateRiseSetArc>>;
    previews: Partial<Record<RiseSetCandidateBodyId, TripodCandidateRiseSetArc>>;
    profiles: ProjectTerrainArcProfiles;
    completed: Partial<Record<RiseSetCandidateBodyId, true>>;
  };
  const [terrainArcResult, setTerrainArcResult] = useState<TerrainArcCalculationResult | null>(null);
  const terrainArcResultRef = useRef<TerrainArcCalculationResult | null>(null);
  const [terrainArcRetrySequence, setTerrainArcRetrySequence] = useState(0);
  const terrainArcRetryStateRef = useRef<{
    request: NonNullable<typeof terrainArcRequest> | null;
    attempt: number;
  }>({ request: null, attempt: 0 });

  // プリセットと一緒に保存した候補線は、現在の計算条件と完全一致する
  // 場合だけ復元する。このeffectを新規計算effectより先に置くことで、
  // terrainArcResultRefが復元値を先に参照でき、同じ小数方位をEドライブへ再要求しない。
  useEffect(() => {
    if (!terrainArcRequest || !terrainArcProjectContextKey ||
      !activePlannerProjectId ||
      loadedProjectTerrainArc?.projectId !== activePlannerProjectId) return;
    const restoredArcs = restoreProjectTerrainArcs(
      loadedProjectTerrainArc.snapshot,
      terrainArcProjectContextKey
    ).filter((arc) => terrainArcRequest.ids.includes(arc.id));
    const storedProfiles = restoreProjectTerrainArcProfiles(loadedProjectTerrainArc.snapshot, terrainArcProjectContextKey);
    const restoredProfiles = Object.fromEntries(terrainArcRequest.ids.flatMap((id) => {
      const profile = storedProfiles[id];
      return profile ? [[id, profile]] : [];
    })) as ProjectTerrainArcProfiles;
    if (restoredArcs.length === 0 && Object.keys(restoredProfiles).length === 0) return;
    const current = terrainArcResultRef.current;
    const existing = current && projectTerrainArcContextKey(current.request) === terrainArcProjectContextKey ? current : null;
    const restoredCompleted = Object.fromEntries(restoredArcs.filter((arc) => restoredProfiles[arc.id]).map((arc) => [arc.id, true]));
    const restored: TerrainArcCalculationResult = {
      request: terrainArcRequest,
      arcs: { ...Object.fromEntries(restoredArcs.map((arc) => [arc.id, arc])), ...existing?.arcs },
      previews: { ...existing?.previews },
      profiles: { ...existing?.profiles, ...restoredProfiles },
      completed: { ...restoredCompleted, ...existing?.completed },
    };
    terrainArcResultRef.current = restored;
    setTerrainArcResult(restored);
  }, [
    terrainArcRequest,
    terrainArcProjectContextKey,
    activePlannerProjectId,
    loadedProjectTerrainArc,
  ]);

  useEffect(() => {
    if (!terrainArcRequest || !terrainArcRequest.expectsTerrain) return;
    const request = terrainArcRequest;
    const controller = new AbortController();
    let retryTimerId: number | undefined;
    void (async () => {
      const previous = terrainArcResultRef.current;
      const contextKey = projectTerrainArcContextKey(request);
      if (verifiedArcPointsRef.current?.contextKey !== contextKey) {
        verifiedArcPointsRef.current = { contextKey, byBody: new Map(), directSections: new Map() };
      }
      const { byBody: verifiedByBody, directSections } = verifiedArcPointsRef.current;
      const reusable = previous !== null &&
        previous.request.subject === request.subject &&
        previous.request.dayStart === request.dayStart &&
        previous.request.dayEnd === request.dayEnd &&
        previous.request.lensCenterHeightMeters === request.lensCenterHeightMeters &&
        previous.request.calculationMode === request.calculationMode &&
        previous.request.maxDistanceMeters === request.maxDistanceMeters &&
        previous.request.refractionWeather === request.refractionWeather &&
        previous.request.accuracyMode === request.accuracyMode &&
        previous.request.refractionMode === request.refractionMode &&
        previous.request.revision === request.revision &&
        previous.request.passKey === request.passKey;
      const arcs: Partial<Record<RiseSetCandidateBodyId, TripodCandidateRiseSetArc>> = reusable && previous
        ? { ...previous.arcs }
        : {};
      const previews = reusable && previous ? { ...previous.previews } : {};
      const profiles = reusable && previous ? { ...previous.profiles } : {};
      const completed: Partial<Record<RiseSetCandidateBodyId, true>> = reusable && previous
        ? { ...previous.completed }
        : {};
      const publish = () => {
        if (controller.signal.aborted) return;
        const result: TerrainArcCalculationResult = {
          request,
          arcs: { ...arcs },
          previews: { ...previews },
          profiles: { ...profiles },
          completed: { ...completed },
        };
        terrainArcResultRef.current = result;
        setTerrainArcResult(result);
      };
      publish();
      let needsRetry = false;
      for (const id of request.ids) {
        if (completed[id]) continue;
        // 候補点の状態変化で表示中の赤線の通信を中断しない。
        // 非表示天体の先読みだけを候補点の計算後まで待つ。
        while (id !== request.priorityId && foregroundTripodStatusRef.current === "calculating") {
          await new Promise<void>((resolve) => window.setTimeout(resolve, 250));
          if (controller.signal.aborted) return;
        }
        try {
          // 時刻ごとの天体方向の計算（数百時刻ぶん）で画面の更新を止めないよう、
          // いったん描画へ処理を譲ってから始める。
          await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
          if (controller.signal.aborted) return;
          const timeline = buildRiseSetArcTimeline({
            id,
            subject: request.subject,
            dayStart: request.dayStart,
            dayEnd: request.dayEnd,
            lensCenterHeightMeters: request.lensCenterHeightMeters,
            calculationMode: request.calculationMode,
            maxDistanceMeters: request.maxDistanceMeters,
            refractionWeather: request.refractionWeather,
            pass: request.passes[id] ?? "day",
            // 地形の起伏を拾えるよう、目安の線（10分刻み）より細かく刻む。
            sampleMinutes: 2,
          });
          if (!timeline) {
            completed[id] = true;
            publish();
            continue;
          }
          const sectionRequest = {
            subject: request.subject,
            lensCenterHeightMeters: request.lensCenterHeightMeters,
            maxDistanceMeters: request.maxDistanceMeters,
            revision: request.revision,
          };
          const focusTime = terrainArcFocusRef.current;
          const windowTimeline = terrainArcWindow(timeline, focusTime);
          const windowBearings = requiredTerrainBearings(windowTimeline);
          const bearings = [...new Set([...windowBearings, ...requiredTerrainBearings(timeline)])];
          // 2分間隔の本線を残し、選択した分だけを追加して精密候補点と照合する。
          const selectedSample = windowTimeline.model.samples.find((sample) => sample.timestampMilliseconds === focusTime);
          const samples = timeline.model.samples.some((sample) => sample.timestampMilliseconds === focusTime) || !selectedSample
            ? timeline.model.samples
            : [...timeline.model.samples, selectedSample].sort((a, b) => a.timestampMilliseconds - b.timestampMilliseconds);
          const displayTimeline = { ...timeline, model: { ...timeline.model, samples } };
          const cached = verifiedByBody.get(id) ?? new Map<number, TripodCandidate>();
          verifiedByBody.set(id, cached);
          let exactLookup: TerrainSectionLookup | undefined;
          let profileRevision = 0;
          const displayLookup = (bearing: number) => exactLookup?.(bearing) ?? directSections.get(bearing) ?? null;
          const updateProfile = async () => {
            const revision = ++profileRevision;
            const available = new Map<number, TerrainSection>();
            const coveredTimes = new Set<number>();
            for (const sample of samples) {
              if (sample.rayAltitudeDegrees <= 0) continue;
              const bearing = terrainSectionBearing(sample.azimuthDegrees);
              const section = displayLookup(bearing);
              if (section) {
                available.set(bearing, section);
                if (Array.prototype.every.call(section.ellipsoidalHeightsMeters, Number.isFinite)) {
                  coveredTimes.add(sample.timestampMilliseconds);
                }
              }
            }
            const arc = await buildTerrainRiseSetArc(displayTimeline, (bearing) => available.get(bearing) ?? null, {
              signal: controller.signal,
              allowMissingSections: true,
              allowRangeLimitPoints: false,
            });
            if (!controller.signal.aborted && revision === profileRevision) {
              profiles[id] = { arc: arc ? { ...arc, kind: "profile" } : null, coveredTimes };
              publish();
            }
            return arc;
          };
          let directWork: Promise<void> | undefined;
          const startDirect = () => {
            if (directWork || controller.signal.aborted || id !== request.priorityId) return;
            const missing = windowBearings.filter((bearing) => !displayLookup(bearing));
            if (missing.length === 0) return;
            directWork = (async () => {
              const lookup = await loadInteractiveTerrainWindow(
                request.subject, request.maxDistanceMeters, missing, controller.signal
              );
              if (!lookup || controller.signal.aborted) return;
              for (const bearing of missing) {
                const section = lookup(bearing);
                if (section) directSections.set(bearing, section);
              }
              await updateProfile();
            })().catch((error: unknown) => {
              if (!controller.signal.aborted) console.warn("選択時刻付近の候補線を更新できませんでした", error);
            });
          };
          const directTimer = window.setTimeout(startDirect, 3_000);
          const sections = await withAbortableTimeout(
            (signal) => loadTerrainSectionLookup({
              ...sectionRequest,
              bearings,
              signal,
              allowPartial: true,
              onProgress: (progress) => {
                if (controller.signal.aborted) return;
                exactLookup = progress.lookup;
                void updateProfile().catch((error: unknown) => {
                  if (!controller.signal.aborted) console.warn("地形断面の候補線を更新できませんでした", error);
                });
              },
            }),
            30_000, "候補線用の地形断面が応答しませんでした", controller.signal
          ).catch(() => null).finally(() => window.clearTimeout(directTimer));
          if (controller.signal.aborted) return;
          if (sections) exactLookup = sections.lookup;
          if (!sections?.complete) startDirect();
          await directWork;
          if (controller.signal.aborted) return;
          const seedArc = await updateProfile();
          if (controller.signal.aborted) return;
          const resolvedPoints = sections?.complete ? cached : new Map<number, TripodCandidate>();
          const verified = seedArc ? await confirmTerrainRiseSetArc(seedArc, {
            selectedTime: focusTime,
            cached: resolvedPoints,
            signal: controller.signal,
            resolveWeather: resolveTripodCandidateRefractionWeather,
            onProgress: (confirmed) => {
              previews[id] = confirmed;
              publish();
            },
          }) : { arc: null, complete: true };
          if (controller.signal.aborted) return;
          if (verified.arc) previews[id] = verified.arc;
          if (!sections?.complete || !verified.complete) {
            needsRetry = true;
            publish();
            continue;
          }
          const arc = verified.arc;
          // 断面由来の線と精密確認できた区間を両方保存する。
          if (arc) {
            arcs[id] = arc;
            delete previews[id];
          }
          completed[id] = true;
          publish();
        } catch (error) {
          if (controller.signal.aborted) return;
          needsRetry = true;
          console.warn(`${id}の標高を加味した三脚候補線を計算できませんでした`, error);
        }
      }
      if (needsRetry && !controller.signal.aborted) {
        // 一時的なTunnel/API障害を、日付変更や再検索などの別操作が起きるまで
        // 放置しない。目安線を表示したまま、現在の被写体について間隔を延ばしながら
        // 自動再試行する（永続障害時に無料枠の通信を浪費しない）。
        const retryState = terrainArcRetryStateRef.current;
        if (retryState.request !== request) {
          retryState.request = request;
          retryState.attempt = 0;
        }
        const retryDelaysMs = [5_000, 15_000, 60_000, 300_000] as const;
        const retryDelayMs = retryDelaysMs[Math.min(retryState.attempt, retryDelaysMs.length - 1)];
        retryState.attempt += 1;
        retryTimerId = window.setTimeout(
          () => setTerrainArcRetrySequence((current) => current + 1),
          retryDelayMs
        );
      } else if (!controller.signal.aborted) {
        terrainArcRetryStateRef.current = { request, attempt: 0 };
      }
    })();
    return () => {
      controller.abort();
      if (retryTimerId !== undefined) window.clearTimeout(retryTimerId);
    };
  }, [terrainArcRequest, terrainArcRetrySequence, resolveTripodCandidateRefractionWeather]);

  const terrainArcSnapshot = useMemo(() => {
    if (!terrainArcProjectContextKey || !terrainArcResult ||
      projectTerrainArcContextKey(terrainArcResult.request) !== terrainArcProjectContextKey) return null;
    const exactArcs = Object.values(terrainArcResult.arcs).filter(
      (arc): arc is TripodCandidateRiseSetArc => arc?.kind === "terrain"
    );
    const profiles = Object.fromEntries(terrainArcResult.request.ids.flatMap((id) => {
      const profile = terrainArcResult.profiles[id];
      return terrainArcResult.completed[id] && profile ? [[id, profile]] : [];
    })) as ProjectTerrainArcProfiles;
    return createProjectTerrainArcSnapshot(terrainArcProjectContextKey, exactArcs, profiles);
  }, [terrainArcProjectContextKey, terrainArcResult]);

  // プリセットを開いた後に両方の候補線が揃った場合も自動保存する。
  useEffect(() => {
    if (!activePlannerProjectId || !terrainArcRequest || !terrainArcSnapshot) return;
    const activeProject = projects.find((project) => project.id === activePlannerProjectId);
    if (!activeProject ||
      activeProject.shootingDateTimeLocal !== dateTimeLocal ||
      activeProject.timeZone !== timeZone ||
      activeProject.cameraSettings.lensCenterHeightMeters !== cameraSettings.lensCenterHeightMeters ||
      Math.abs(activeProject.subject.latitude - terrainArcRequest.subject.latitude) > 1e-10 ||
      Math.abs(activeProject.subject.longitude - terrainArcRequest.subject.longitude) > 1e-10) return;
    const snapshot = terrainArcSnapshot;
    const signature = JSON.stringify([snapshot.contextKey, snapshot.arcs, snapshot.profiles]);
    if (savedProjectTerrainArcSignaturesRef.current.get(activePlannerProjectId) === signature) return;
    savedProjectTerrainArcSignaturesRef.current.set(activePlannerProjectId, signature);
    void saveProjectTerrainArcSnapshot(activePlannerProjectId, snapshot).catch((error: unknown) => {
      console.warn("プリセットの確定三脚候補線を保存できませんでした", error);
    });
  }, [
    activePlannerProjectId,
    terrainArcRequest,
    terrainArcSnapshot,
    projects,
    dateTimeLocal,
    timeZone,
    cameraSettings.lensCenterHeightMeters,
  ]);

  // 地図・候補選択・方位線には、表示中の時刻と探索条件で得た座標だけを渡す。
  const displayedTripodCandidates = useMemo(() =>
    !subjectPoint ? [] : farthestTripodCandidatesByBody(tripodCandidates.filter((candidate) => {
      const context = tripodCandidateContexts.current.get(candidate);
      return context?.subject === subjectPoint &&
        context.timestampMilliseconds === selectedDate.getTime() &&
        context.lensCenterHeightMeters === cameraSettings.lensCenterHeightMeters &&
        context.calculationMode === calculationMode &&
        context.refractionWeather === previewRefractionWeather &&
        context.accuracyMode === precisionSettings.accuracyMode &&
        context.refractionMode === precisionSettings.refractionCorrectionMode &&
        context.maxDistanceMeters === precisionSettings.tripodSearchMaxDistanceMeters &&
        context.doubleCheckEnabled === precisionSettings.tripodCandidateDoubleCheckEnabled;
    })),
  [subjectPoint, tripodCandidates, selectedDate, cameraSettings.lensCenterHeightMeters,
    calculationMode, previewRefractionWeather, precisionSettings]);
  const tripodSearchLines = useMemo(
    () => alignTripodSearchBaseLines(tripodSearchBaseLines, displayedTripodCandidates),
    [tripodSearchBaseLines, displayedTripodCandidates]
  );
  useEffect(() => {
    const viewer = mapViewerRef.current;
    if (!viewer || viewer.isDestroyed()) return;
    if (mapDisplayMode !== "3d" || !mapReady) {
      clearTripodSearchLineEntities(viewer);
      return;
    }
    updateTripodSearchLineEntities(viewer, tripodSearchLines);
    return () => {
      if (!viewer.isDestroyed()) clearTripodSearchLineEntities(viewer);
    };
  }, [tripodSearchLines, mapDisplayMode, mapReady]);

  // 地形断面から計算した線を残し、精密確認した区間は別の実線として重ねる。
  const tripodCandidateRiseSetArcs = useMemo(() => {
    if (!terrainArcRequest) return [];
    const result = terrainArcResult;
    // 同じ条件で再試行している間も、それまでに求めた線を利用する。
    const sameLine = result !== null && (result.request === terrainArcRequest || (
      result.request.subject === terrainArcRequest.subject &&
      result.request.dayStart === terrainArcRequest.dayStart &&
      result.request.dayEnd === terrainArcRequest.dayEnd &&
      result.request.lensCenterHeightMeters === terrainArcRequest.lensCenterHeightMeters &&
      result.request.calculationMode === terrainArcRequest.calculationMode &&
      result.request.maxDistanceMeters === terrainArcRequest.maxDistanceMeters &&
      result.request.refractionWeather === terrainArcRequest.refractionWeather &&
      result.request.accuracyMode === terrainArcRequest.accuracyMode &&
      result.request.refractionMode === terrainArcRequest.refractionMode &&
      result.request.revision === terrainArcRequest.revision &&
      result.request.passKey === terrainArcRequest.passKey
    ));
    const exactCandidates = new Map(
      displayedTripodCandidates.map((candidate) => [candidate.id, candidate] as const)
    );
    const fallbackArcs = new Map(
      tripodCandidateRiseSetBaseArcs.map((arc) => [arc.id, arc] as const)
    );
    return terrainArcRequest.ids.flatMap((id) => {
      if (!celestialVisibility[id]) return [];
      const progress = terrainArcRequest.expectsTerrain && sameLine ? result : null;
      const profile = progress?.profiles[id];
      const candidate = exactCandidates.get(id);
      let guideArc = fallbackArcs.get(id);
      // 被写体直下の高さで交点が得られないときは、確定点の実際の地表高を目安に使う。
      if (!guideArc && candidate?.solutionType === "aligned") {
        guideArc = buildTripodCandidateRiseSetArc({
          ...terrainArcRequest,
          id,
          pass: terrainArcRequest.passes[id] ?? "day",
          sampleMinutes: 2,
          referenceGroundEllipsoidalHeightMeters: ellipsoidalHeightMeters(candidate),
        }) ?? undefined;
      }
      return buildDisplayedTripodCandidateArcs({
        terrainArc: progress?.arcs[id] ?? progress?.previews[id],
        profileArc: profile?.arc ?? undefined,
        profileCoveredTimes: profile?.coveredTimes,
        guideArc,
        candidate,
        timestampMilliseconds: selectedDate.getTime(),
      });
    });
  }, [
    terrainArcRequest,
    terrainArcResult,
    tripodCandidateRiseSetBaseArcs,
    displayedTripodCandidates,
    selectedDate,
    celestialVisibility,
  ]);

  // 2026-10-01: 2DではMap2DOverlayが三脚候補点を描画しているが、3D側には
  // 対応するCesium Entityが無く、候補計算が正常でも点だけ表示されなかった。
  // 2Dと同じdisplayedTripodCandidatesを唯一の描画元として3Dへ反映し、
  // 非表示天体の候補は2Dと同様に除外する。計算値そのものは変更しない。
  useEffect(() => {
    const viewer = mapViewerRef.current;
    if (!viewer || viewer.isDestroyed()) return;
    if (mapDisplayMode !== "3d" || !mapReady) {
      clearTripodCandidateEntities(viewer);
      return;
    }
    const visibleCandidates = displayedTripodCandidates.filter(
      (candidate) => celestialVisibility[candidate.id]
    );
    updateTripodCandidateEntities(
      viewer,
      visibleCandidates,
      tripodCandidateRiseSetArcs
    );
    return () => {
      if (!viewer.isDestroyed()) clearTripodCandidateEntities(viewer);
    };
  }, [displayedTripodCandidates, celestialVisibility, mapDisplayMode, mapReady, subjectPoint, tripodCandidateRiseSetArcs]);

  useEffect(() => {
    const viewer = mapViewerRef.current;
    if (!viewer || viewer.isDestroyed()) return;
    if (mapDisplayMode !== "3d" || !mapReady || !subjectPoint || !tripodPoint) {
      clearTripodSubjectSightLineEntity(viewer);
      return;
    }
    updateTripodSubjectSightLineEntity(
      viewer,
      subjectPoint,
      tripodPoint,
      cameraSettings.lensCenterHeightMeters
    );
    return () => {
      if (!viewer.isDestroyed()) clearTripodSubjectSightLineEntity(viewer);
    };
  }, [
    mapDisplayMode,
    mapReady,
    subjectPoint,
    tripodPoint,
    cameraSettings.lensCenterHeightMeters,
  ]);

  useEffect(() => {
    const enabledPoints = tripodCandidateSourcePoints.filter(
      (point) => celestialVisibility[point.id]
    );
    if (!subjectPoint || enabledPoints.length === 0) {
      tripodCandidatesRef.current = [];
      lastConfirmedTripodCandidatesRef.current = [];
      lastConfirmedTripodSubjectRef.current = null;
      setTripodCandidates([]);
      setTripodCandidateCalculationStatus("idle");
      return;
    }
    if (timelineInteracting) {
      // 操作停止後に選択時刻のDEM精密計算を一度だけ実行する。
      return;
    }
    if (isBearingProfileDownloadActive) {
      // 2026-09-10追記（実機報告：修正を適用してもなお「計算中…経過106秒」
      // の表示が伸び続けた）: このガードはcleanup(controller.abort())で
      // 実際の通信・計算は正しく止めていたが、tripodCandidateCalculationStatus
      // を更新していなかったため、直前の"calculating"表示が古いまま残り、
      // 進捗interval（この値だけを見て動く）が実際には止まった計算の
      // 経過時間を延々と数え続けているように見えていた（実害は無いが
      // 「直っていないように見える」実質的な不具合）。一時停止中であることを
      // 専用のstatusとして明示する。
      setTripodCandidateCalculationStatus("paused");
      return;
    }

    // 直前の確定候補を天体IDごとの距離ヒントとして保持する。時刻操作後の
    // 再計算や被写体ピンの微調整では、実際の解が前回とほぼ同じ距離帯に
    // あることが多く、これを渡すとDEMの全距離走査（コールドスタート）を
    // 避けて1点確認または近傍のみの狭い走査で済むことが多い
    // （spotPresetSearch.tsの前回距離再利用と同じ仕組み）。
    // 外れていた場合は自動的に従来どおりの全距離走査へフォールバックする。
    //
    // ただし被写体そのものが切り替わった場合、前回の距離ヒントはほぼ確実に
    // 無関係（別の場所までの距離）であり、渡すと「ヒント周辺の無駄な探索」
    // →「結局全距離走査」という二度手間で逆に遅くなる。被写体の緯度経度が
    // 前回と十分近い（同一被写体とみなせる、約10m以内）場合だけヒントを使う。
    const SUBJECT_SAME_THRESHOLD_METERS = 10;
    const previousHintSubject = tripodHintSubjectRef.current;
    const isSameSubjectAsBefore =
      previousHintSubject !== null &&
      calculateKarneyLineMetrics(
        { latitude: previousHintSubject.latitude, longitude: previousHintSubject.longitude, height: 0 } as GroundPoint,
        { latitude: subjectPoint.latitude, longitude: subjectPoint.longitude, height: 0 } as GroundPoint
      ).distanceMeters <= SUBJECT_SAME_THRESHOLD_METERS;
    tripodHintSubjectRef.current = {
      latitude: subjectPoint.latitude,
      longitude: subjectPoint.longitude,
    };
    const lastConfirmedSubject = lastConfirmedTripodSubjectRef.current;
    const canReuseLastConfirmed =
      lastConfirmedSubject !== null &&
      calculateKarneyLineMetrics(
        { latitude: lastConfirmedSubject.latitude, longitude: lastConfirmedSubject.longitude, height: 0 } as GroundPoint,
        { latitude: subjectPoint.latitude, longitude: subjectPoint.longitude, height: 0 } as GroundPoint
      ).distanceMeters <= SUBJECT_SAME_THRESHOLD_METERS;
    const preferredDistancesById = canReuseLastConfirmed
      ? lastConfirmedTripodCandidatesRef.current.reduce(
          (result, candidate) => {
            const current = result[candidate.id];
            if (current === undefined || candidate.distanceMeters > current) {
              result[candidate.id] = candidate.distanceMeters;
            }
            return result;
          },
          {} as Partial<Record<TripodCandidate["id"], number>>
        )
      : (isSameSubjectAsBefore
          ? tripodCandidatesRef.current.reduce(
              (result, candidate) => {
                const current = result[candidate.id];
                if (current === undefined || candidate.distanceMeters > current) {
                  result[candidate.id] = candidate.distanceMeters;
                }
                return result;
              },
              {} as Partial<Record<TripodCandidate["id"], number>>
            )
          : undefined);

    const initialDirectionObserver = tripodPointRef.current
      ? withLensCenterHeight(
          tripodPointRef.current,
          cameraSettings.lensCenterHeightMeters,
          "三脚候補初期方向観測点"
        )
      : undefined;

    // 完全一致結果キャッシュ Phase 1: 標準大気時だけ、同一アプリ実行中の
    // メモリ結果を再利用する。自動気象時は候補地点で解決される気象データの
    // immutableな版情報をまだ持てないため、誤った再利用を避けて無効化する。
    const exactCacheEnabled = precisionSettings.refractionCorrectionMode === "standard";
    // キャッシュを無効にする自動気象時でも、重複探索判定には完全な入力キーを
    // 使う。天体方位・カメラ高などを省いた簡易キーは、異なる探索を同一と誤認する。
    const calculationKey = exactTripodCacheKey({
      subject: subjectPoint,
      points: enabledPoints,
      cameraSettings,
      date: selectedDate,
      calculationMode,
      previewAspectRatio,
      viewCorrection: previewViewCorrection,
      refractionWeather: previewRefractionWeather,
      doubleCheckEnabled: precisionSettings.tripodCandidateDoubleCheckEnabled,
      initialDirectionObserver,
      accuracyMode: precisionSettings.accuracyMode,
      refractionMode: precisionSettings.refractionCorrectionMode,
      preferredDistancesById,
    });
    const candidateContext = {
      subject: subjectPoint,
      timestampMilliseconds: selectedDate.getTime(),
      lensCenterHeightMeters: cameraSettings.lensCenterHeightMeters,
      calculationMode,
      refractionWeather: previewRefractionWeather,
      accuracyMode: precisionSettings.accuracyMode,
      refractionMode: precisionSettings.refractionCorrectionMode,
      maxDistanceMeters: precisionSettings.tripodSearchMaxDistanceMeters,
      doubleCheckEnabled: precisionSettings.tripodCandidateDoubleCheckEnabled,
    };
    const rememberTripodCandidateContexts = (candidates: TripodCandidate[]) => {
      for (const candidate of candidates) tripodCandidateContexts.current.set(candidate, candidateContext);
    };
    const exactCacheKey = exactCacheEnabled ? calculationKey : null;
    const exactCachedCandidates = exactCacheKey
      ? getExactTripodCandidates(exactCacheKey)
      : null;
    if (exactCachedCandidates) {
      rememberTripodCandidateContexts(exactCachedCandidates);
      tripodCandidatesRef.current = exactCachedCandidates;
      lastConfirmedTripodCandidatesRef.current = exactCachedCandidates;
      lastConfirmedTripodSubjectRef.current = { latitude: subjectPoint.latitude, longitude: subjectPoint.longitude };
      setTripodCandidates(exactCachedCandidates);
      setTripodCandidateCalculationStatus("complete");
      return;
    }

    const activeCalculation = tripodCalculationInFlightRef.current;
    if (activeCalculation?.key === calculationKey) return;
    const runId = tripodCalculationRunIdRef.current + 1;
    tripodCalculationRunIdRef.current = runId;
    tripodCalculationInFlightRef.current = { key: calculationKey, runId };
    const releaseInFlight = () => {
      if (tripodCalculationInFlightRef.current?.runId === runId) {
        tripodCalculationInFlightRef.current = null;
      }
    };

    // キャッシュ・気象・地形I/Oを待たず、WGS84楕円体との理論交点を概算候補
    // として即時表示する。精密探索が完了した天体からaligned候補へ置き換える。
    // 同じ被写体では直前の結果を保持し、今回の条件で確定した点から表示する。
    if (!canReuseLastConfirmed) {
      tripodCandidatesRef.current = [];
      setTripodCandidates([]);
    } else {
      tripodCandidatesRef.current = lastConfirmedTripodCandidatesRef.current;
      setTripodCandidates(lastConfirmedTripodCandidatesRef.current);
    }
    setTripodCandidateCalculationStatus("calculating");

    let cancelled = false;
    const controller = new AbortController();
    tripodCalculationAbortRef.current = controller;
    const timer = window.setTimeout(() => {
      void (async () => {
        let operationStarted = false;
        // watchdogTimedOutは catch ブロックからも参照するため、try の外側
        // （operationStartedと同じスコープ）で宣言する。
        const watchdogTimedOut = { current: false };
        try {
          // 2026-09-05追記（全面設計変更）: 「方位ごとに実測地形プロファイルを
          // 保存し、高度（＝時刻）に関わらずどのパターンでも使い回す」方式。
          // 日付・時刻には一切依存しない。合わなければ即座に下のtry本体
          // （既存の通常探索）へフォールバックするだけの安全設計。
          // 2026-10-10（精度最優先）: 保存済みの断面（方位1度刻み・30m間隔）で当たりを付け、
          // その前後だけを本探索する高速経路は使わない。断面に現れない重なり位置（実際の
          // 方位は保存方位から最大0.5度ずれる。10km先で約87m横）を探さずに確定してしまう
          // ため。常に全範囲の本探索を行う。ダウンロード済みの地形データそのものは、
          // 本探索が端末内から読むので引き続き使われる。
          const bearingProfileResult = PRECISION_FIRST_FULL_SEARCH ? null : await tryUseBearingProfileCache(
            subjectPoint,
            enabledPoints,
            cameraSettings,
            selectedDate,
            calculationMode,
            previewRefractionWeather,
            initialDirectionObserver,
            controller.signal,
            // 通常探索と同じ探索上限。保存済みの断面がここまで届いていない場合は使わない。
            registeredProfileCoverageDistanceMeters(
              subjectPoint.latitude,
              subjectPoint.longitude,
              precisionSettings.tripodSearchMaxDistanceMeters
            )
          );
          if (cancelled || controller.signal.aborted) return;
          // 方位プロファイルは高速化専用。空配列を「正常完了」と扱うと、
          // 候補0件のまま status=complete になり、候補ボタンがdisabledのまま
          // 「確定した三脚候補」と表示される。確定候補が1件以上ある場合だけ
          // 高速経路を採用し、0件/nullはauthoritativeな通常探索へ進める。
          if (bearingProfileResult && bearingProfileResult.length > 0) {
            rememberTripodCandidateContexts(bearingProfileResult);
            tripodCandidatesRef.current = bearingProfileResult;
            lastConfirmedTripodCandidatesRef.current = bearingProfileResult;
            lastConfirmedTripodSubjectRef.current = {
              latitude: subjectPoint.latitude,
              longitude: subjectPoint.longitude,
            };
            setTripodCandidates(bearingProfileResult);
            setTripodCandidateCalculationStatus("complete");
            if (exactCacheKey) setExactTripodCandidates(exactCacheKey, bearingProfileResult);
            return;
          }

          // キャッシュは高速化専用。IndexedDB破損などで読み出せなくても、
          // authoritativeな通常探索は必ず開始して候補表示を止めない。
          let persistedSeeds: Awaited<ReturnType<typeof loadPersistentTripodSeeds>> = {};
          try {
            persistedSeeds = await waitForOptionalTripodCache(
              loadPersistentTripodSeeds(subjectPoint, enabledPoints),
              {},
              "三脚候補seedキャッシュの待機を打ち切り、通常探索を開始します"
            );
          } catch (error) {
            console.warn("三脚候補seedキャッシュを読み出せないため通常探索を続行します", error);
          }
          if (cancelled || controller.signal.aborted) return;
          const persistedDistances = Object.fromEntries(
            Object.entries(persistedSeeds).map(([id, seed]) => [id, seed?.distanceMeters])
          ) as Partial<Record<TripodCandidate["id"], number>>;
          const mergedPreferredDistances = {
            ...persistedDistances,
            ...(preferredDistancesById ?? {}),
          };

          // 保存済みDEMのウォームアップも高速化専用。失敗時は通常の端末キャッシュ
          // / API経路へそのまま進み、探索開始自体を失敗させない。
          const persistedSeedPoints = Object.values(persistedSeeds)
            .filter((seed): seed is NonNullable<typeof seed> => Boolean(seed))
            .map((seed) => ({ latitude: seed.latitude, longitude: seed.longitude }));
          if (persistedSeedPoints.length > 0) {
            try {
              await waitForOptionalTripodCache(
                warmGsiDeviceTilesFromPersistentCache(persistedSeedPoints),
                undefined,
                "三脚候補DEMキャッシュの事前読込待機を打ち切り、通常探索を開始します"
              );
            } catch (error) {
              console.warn("三脚候補DEMキャッシュを事前読込できないため通常探索を続行します", error);
            }
            if (cancelled || controller.signal.aborted) return;
          }

          beginOperationTag("calculateTripodCandidates");
          // 2026-09-02追記: 重い候補探索の間、プレビューの見た目をワイヤー
          // フレーム（形だけ）に切り替え、テクスチャ読み込みを省略して
          // 探索側の通信と取り合わないようにする。地面はGoogleタイルモード
          // では対象外（setPreviewWireframeMode内でGoogle 3Dは除外済み）。
          // 2026-09-05修正（実機報告：「3Dマップ表示中、時間を動かすたびに
          // 地図が読み込み直される」）: このmapViewerRefは2D表示中は小さな
          // プレビュー欄（隠れている）を指すが、3D地図表示中は同じ
          // インスタンスがユーザーが実際に操作している画面下の3D地図
          // そのものになる。3D地図表示中にもワイヤーフレーム化していた
          // ため、時間スライダーを動かすたびに探索の開始・終了で
          // ユーザーが見ている地図のテクスチャが消えて（ワイヤーフレーム化）
          // また現れる（元に戻る）、という「読み込み直し」に見える動きに
          // なっていた。3D地図表示中はこの最適化自体を行わない
          // （プレビューが隠れている2D表示中だけ有効にする）。
          if (mapDisplayModeRef.current !== "3d") {
            const previewViewer = mapViewerRef.current;
            if (previewViewer) setPreviewWireframeMode(previewViewer, true);
          }
          operationStarted = true;
          // 2026-09-29修正: 「探索開始から90秒」の固定タイマーではなく、
          // liveTrace/地形往復の最終更新時刻を監視する無進捗Watchdogにする。
          // 正常に次工程へ進んでいる限り、探索総時間が90秒を超えても中断しない。
          const watchdogStartedAtMs = Date.now();
          let watchdogInterval: ReturnType<typeof setInterval> | undefined;
          let watchdogRejected = false;
          const watchdogPromise = new Promise<never>((_, reject) => {
            watchdogInterval = setInterval(() => {
              if (watchdogRejected) return;
              const lastActivityAtMs = getTripodCandidateLastActivityAtMs(watchdogStartedAtMs);
              const stalledMs = Date.now() - lastActivityAtMs;
              if (stalledMs < TRIPOD_CANDIDATE_WATCHDOG_STALL_TIMEOUT_MS) return;

              watchdogRejected = true;
              watchdogTimedOut.current = true;
              controller.abort();
              reject(new Error(
                `TRIPOD_CANDIDATE_WATCHDOG_TIMEOUT: no progress for ${Math.round(stalledMs)}ms`
              ));
            }, TRIPOD_CANDIDATE_WATCHDOG_POLL_MS);
          });
          let candidates: Awaited<ReturnType<typeof calculateTripodCandidates>>;
          try {
            candidates = await Promise.race([
              calculateTripodCandidates(
                subjectPoint,
                enabledPoints,
                cameraSettings,
                selectedDate,
                calculationMode,
                undefined,
                controller.signal,
                previewAspectRatio,
                // 2026-09-02追記（明示指示により）: 距離ヒントが無い初回探索の
                // 対象範囲を、精度設定で選べる上限（既定10km、最大50km）に
                // 絞る。範囲を狭めることで、探索が触れる地形タイルの種類が
                // 減り速度が向上する。距離ヒントがある再探索（時刻操作後の
                // 微調整等）はmergedPreferredDistances側で個別に狭められる
                // ため、ここでは初回探索の上限だけを制御する。
                {
                  minMeters: ABSOLUTE_MIN_DISTANCE_METERS,
                  maxMeters: registeredProfileCoverageDistanceMeters(
                    subjectPoint.latitude,
                    subjectPoint.longitude,
                    precisionSettings.tripodSearchMaxDistanceMeters
                  ),
                },
                undefined,
                previewRefractionWeather,
                mergedPreferredDistances,
                resolveTripodCandidateRefractionWeather,
                precisionSettings.tripodCandidateDoubleCheckEnabled,
                initialDirectionObserver,
                // 2026-09-02変更（明示指示により）: 計算中の暫定候補は地図に
                // 表示しない方針になったため、この通知を受けてもstateを更新
                // しない（頻繁な再描画の発生源そのものを止める）。コールバック
                // 自体は下層の探索ロジック（進捗診断等）に影響しないよう残す。
                () => {},
                (resolvedId, resolvedCandidates) => {
                  if (cancelled || controller.signal.aborted || resolvedCandidates.length === 0) return;
                  rememberTripodCandidateContexts(resolvedCandidates);
                  // 先に完了した天体の全交点を即時表示し、遅い天体の完了を待たない。
                  setTripodCandidates((current) => {
                    if (cancelled || controller.signal.aborted) return current;
                    const merged = [
                      ...current.filter((candidate) => candidate.id !== resolvedId),
                      ...resolvedCandidates,
                    ];
                    tripodCandidatesRef.current = merged;
                    return merged;
                  });
                },
                previewViewCorrection
              ),
              watchdogPromise,
            ]);
          } finally {
            if (watchdogInterval !== undefined) clearInterval(watchdogInterval);
          }
          if (!cancelled) {
            const displayedCandidates = candidates;
            rememberTripodCandidateContexts(displayedCandidates);
            tripodCandidatesRef.current = displayedCandidates;
            lastConfirmedTripodCandidatesRef.current = displayedCandidates;
            lastConfirmedTripodSubjectRef.current = { latitude: subjectPoint.latitude, longitude: subjectPoint.longitude };
            setTripodCandidates(displayedCandidates);
            setTripodCandidateCalculationStatus(
              candidates.length > 0 ? "complete" : "no-solution"
            );
            // Persist only final aligned candidates as future search seeds. A seed
            // can only narrow the first search window; it can never bypass final
            // convergence/refinement or the wide-scan fallback.
            void savePersistentTripodSeeds(subjectPoint, enabledPoints, candidates).catch((error) => {
              console.warn("三脚候補seedキャッシュを保存できませんでした", error);
            });
            if (exactCacheKey) setExactTripodCandidates(exactCacheKey, candidates);
          }
        } catch (error) {
          if (isAbortError(error) && !watchdogTimedOut.current) return;
          console.warn("三脚候補地点を計算できませんでした", error);
          if (!cancelled) {
            // 同一被写体では、再試行時の距離ヒントとして前回の確定結果を保持する。
            if (canReuseLastConfirmed) {
              tripodCandidatesRef.current = lastConfirmedTripodCandidatesRef.current;
              setTripodCandidates(lastConfirmedTripodCandidatesRef.current);
            } else {
              tripodCandidatesRef.current = [];
              setTripodCandidates([]);
            }
            setTripodCandidateCalculationStatus("error");
            const isWatchdogTimeout = watchdogTimedOut.current;
            showUserNotice({
              key: "tripod-candidate-calculation",
              tone: "error",
              message: isWatchdogTimeout
                ? "三脚候補の計算で3分間進捗を確認できなかったため中断しました。通信状態をご確認のうえ再試行してください。"
                // 内部のエラー文は画面に出さない（下の「詳細をコピー」の中身にだけ入る）。
                : "地形データを取得できず、三脚候補を計算できませんでした。通信状態を確認して再試行してください。",
              diagnosticDetail: buildDiagnosticDetail("三脚候補計算", error, {
                天体: enabledPoints.map((point) => point.id).join(","),
                日時: selectedDate.toISOString(),
                焦点距離mm: cameraSettings.focalLengthMm,
                カメラ高m: cameraSettings.lensCenterHeightMeters,
              }),
              actionLabel: "再試行",
              onAction: () => setTripodCandidateRetrySequence((current) => current + 1),
            });
          }
        } finally {
          if (operationStarted) endOperationTag("calculateTripodCandidates");
          releaseInFlight();
          // ワイヤーフレーム表示を通常へ戻す（探索の成功・失敗に関わらず）。
          {
            const previewViewer = mapViewerRef.current;
            if (previewViewer) setPreviewWireframeMode(previewViewer, false);
          }
          // 2026-09-02追記（実機診断より）: 重い候補探索（数十秒規模）が
          // 実際の通信帯域とメインスレッドを占有している間、プレビューの
          // 自動更新（最初の1回＋条件付きでもう1回）がその間に間に合わず
          // 失敗すると、それ以降は何も自動で再試行されず、探索が終わって
          // 帯域が空いた後もユーザーが焦点距離を操作する等、何か別の
          // 操作をするまでプレビューが黒いまま残ることが実機で確認された。
          // 探索完了（成功・失敗どちらでも帯域は空く）を、プレビュー再試行の
          // 自然なきっかけとして使う。cancelled時（新しい検索に差し替わった
          // 場合）は最新の検索側で改めて処理されるため、ここでは起こさない。
          if (!cancelled) setPreviewRetrySequence((current) => current + 1);
        }
      })();
    }, 0);

    return () => {
      cancelled = true;
      controller.abort();
      if (tripodCalculationAbortRef.current === controller) {
        tripodCalculationAbortRef.current = null;
      }
      window.clearTimeout(timer);
      releaseInFlight();
    };
  }, [
    subjectPoint,
    tripodCandidateSourcePoints,
    celestialVisibility,
    cameraSettings,
    selectedDate,
    calculationMode,
    previewAspectRatio,
    previewRefractionWeather,
    previewViewCorrection,
    resolveTripodCandidateRefractionWeather,
    timelineInteracting,
    precisionSettings.accuracyMode,
    precisionSettings.refractionCorrectionMode,
    precisionSettings.tripodCandidateDoubleCheckEnabled,
    precisionSettings.tripodSearchMaxDistanceMeters,
    isBearingProfileDownloadActive,
    tripodCandidateRetrySequence,
    showUserNotice,
  ]);

  useEffect(() => {
    if (!mapRef.current) {
      return;
    }

    const accuracyMode = precisionSettings.accuracyMode;

    let disposed = false;
    let localViewer: Viewer | null = null;

    // 2026-08-25追記: 開発者1人のCesium ionトークンを全ユーザーで共有する
    // 方式（VITE_CESIUM_ION_TOKEN）から、各ユーザーが自分のCesium ion
    // アカウントを接続して使う方式（BYOA）へ切り替えた。標準モードは
    // Cesium ionトークンに一切依存しない（createMapViewer内の
    // createStandardViewerはtokenを受け取らない）ため、この変更で標準
    // モードの動作は変わらない。
    const authorizeHighPrecision = async (): Promise<{ available: boolean; token: string | undefined }> => {
      if (accuracyMode !== "highest") return { available: true, token: undefined };

      const cesiumToken = await getValidCesiumIonAccessToken();
      if (!cesiumToken) {
        console.warn("Cesium ion未接続のため標準モードへフォールバックします");
        showUserNotice({
          key: "cesium-ion-connect-prompt",
          tone: "error",
          message: "Googleタイルモードを利用するには、ご自身のCesium ionアカウントの接続が必要です。標準モードで表示しています。",
          actionLabel: "接続する",
          onAction: requestCesiumIonConnection,
        });
        return { available: false, token: undefined };
      }

      // 2026-09-07修正: 利用量カウントはここ（Googleモード認可時）では行わない。
      // 実際のroot tileset取得と1対1に近づけるため、
      // createMapViewer.ts の createGooglePhotorealistic3DTileset() 呼び出し直前で
      // 記録・500警告・800停止を一元管理する。
      return { available: true, token: cesiumToken };
    };

    void authorizeHighPrecision()
      .then(({ available, token }) =>
        createMapViewer(
          mapRef.current!,
          token,
          available ? accuracyMode : "standard",
          setStatus,
          precisionSettings.terrainShadingEnabled,
          {
            ...mapCenterRef.current,
            // 2D起動時は詳細タイルを初期地点で先読みせず、実際の三脚視点へ
            // 移動してから必要なタイルだけ要求する。
            heightMeters: mapDisplayModeRef.current === "3d" ? 1_200 : 2_000_000,
          },
          () => {
            if (!disposed) setPreviewRetrySequence((current) => current + 1);
          }
        )
      )
      .then((viewer) => {
        if (disposed) {
          viewer.destroy();
          return;
        }

        localViewer = viewer;
        mapViewerRef.current = viewer;
        // Cesiumは上側撮影プレビューの描画・3D pick・既存の精度検証専用。
        // 下側Google MapsとはDOM上も操作上も接続せず、自動描画ループを止める。
        viewer.useDefaultRenderLoop = false;
        setMapReady(true);
        setSearchMessage("3D撮影プレビューの読込が完了しました");
        setUserNotice((current) =>
          current?.key === "map-initialization" ? null : current
        );
      })
      .catch((error) => {
        console.error("3Dマップ初期化エラー:", error);
        const message = toUserFacingErrorMessage(error, "map");
        setStatus(message);
        showUserNotice({
          key: "map-initialization",
          tone: "error",
          message,
          actionLabel: "再試行",
          onAction: () => setMapInitializationAttempt((current) => current + 1),
        });
      });

    return () => {
      disposed = true;
      mapViewerRef.current = null;
      setMapReady(false);

      if (localViewer && !localViewer.isDestroyed()) {
        localViewer.destroy();
      }
    };
  }, [
    mapInitializationAttempt,
    precisionSettings.accuracyMode,
    precisionSettings.terrainShadingEnabled,
    requestCesiumIonConnection,
    setSearchMessage,
    showUserNotice,
  ]);

  // 2026-09-04追記: プレビュー同時表示（previewDualViewerActive）がONの間
  // だけ、プレビュー専用の2つ目のCesium Viewerを生成する。地図側の
  // メインViewer（mapViewerRef）とは完全に独立しており、地図のインタラ
  // クティブ操作・ピン表示には一切関与しない（撮影プレビューは三脚・被写体
  // 座標から計算したカメラ位置を映すだけで、地図側のエンティティを必要と
  // しないため）。OFFに戻す・3D地図を閉じる・アンマウント時に破棄する。
  useEffect(() => {
    if (mapDisplayMode !== "3d" || !previewDualViewerActive) {
      previewSecondaryViewerRef.current = null;
      setPreviewSecondaryViewerReady(false);
      return;
    }
    const host = previewMapHostRef.current;
    if (!host) return;

    let disposed = false;
    let localViewer: Viewer | null = null;
    const accuracyMode = precisionSettings.accuracyMode;
    setPreviewSecondaryViewerStatus("プレビュー用の3Dデータを読み込み中…");

    const authorize = async (): Promise<{ available: boolean; token: string | undefined }> => {
      if (accuracyMode !== "highest") return { available: true, token: undefined };
      const cesiumToken = await getValidCesiumIonAccessToken();
      if (!cesiumToken) return { available: false, token: undefined };
      return { available: true, token: cesiumToken };
    };

    void authorize()
      .then(({ available, token }) =>
        createMapViewer(
          host,
          token,
          available ? accuracyMode : "standard",
          setPreviewSecondaryViewerStatus,
          precisionSettings.terrainShadingEnabled,
          { ...mapCenterRef.current, heightMeters: 2_000_000 },
          () => {
            if (!disposed) setPreviewRetrySequence((current) => current + 1);
          }
        )
      )
      .then((viewer) => {
        if (disposed) {
          viewer.destroy();
          return;
        }
        localViewer = viewer;
        previewSecondaryViewerRef.current = viewer;
        viewer.useDefaultRenderLoop = false;
        setPreviewSecondaryViewerReady(true);
        setPreviewSecondaryViewerStatus("");
      })
      .catch((error) => {
        console.error("プレビュー同時表示用Viewerの初期化エラー:", error);
        if (!disposed) {
          setPreviewSecondaryViewerStatus(
            toUserFacingErrorMessage(error, "map")
          );
        }
      });

    return () => {
      disposed = true;
      previewSecondaryViewerRef.current = null;
      setPreviewSecondaryViewerReady(false);
      if (localViewer && !localViewer.isDestroyed()) {
        localViewer.destroy();
      }
    };
  }, [
    mapDisplayMode,
    previewDualViewerActive,
    precisionSettings.accuracyMode,
    precisionSettings.terrainShadingEnabled,
  ]);

  useEffect(() => {
    if (!celestialVisibility.milkyWay && lightPollutionEnabled) {
      setLightPollutionEnabled(false);
    }
  }, [celestialVisibility.milkyWay, lightPollutionEnabled]);

  useEffect(() => {
    const element = previewSectionRef.current;

    if (!element) {
      return;
    }

    const updateAspect = () => {
      const rect = element.getBoundingClientRect();
      const nextAspectRatio = rect.height > 0 ? rect.width / rect.height : 16 / 9;
      setPreviewViewportAspectRatio((current) =>
        current === nextAspectRatio ? current : nextAspectRatio
      );
    };

    updateAspect();
    const observer = new ResizeObserver(updateAspect);
    observer.observe(element);

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = mapSectionRef.current;
    if (!element) return;
    const updateSize = () => {
      const rect = element.getBoundingClientRect();
      const width = Math.max(1, rect.width);
      const height = Math.max(1, rect.height);
      setMapSize((current) =>
        current.width === width && current.height === height
          ? current
          : { width, height }
      );
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    saveToLocalStorage(
      "ksg-camera-settings",
      JSON.stringify(cameraSettings)
    );
  }, [cameraSettings]);

  useEffect(() => {
    saveToLocalStorage(
      "ksg-camera-view-correction",
      JSON.stringify(previewViewCorrection)
    );
  }, [previewViewCorrection]);

  useEffect(() => {
    savePrecisionSettingsToStorage(precisionSettings);
  }, [precisionSettings]);


  useEffect(() => {
    saveToLocalStorage(
      LAST_MAP_STATE_STORAGE_KEY,
      JSON.stringify({ center: mapCenter, zoom: mapZoom, mapType, displayMode: mapDisplayMode })
    );
  }, [mapCenter, mapType, mapZoom, mapDisplayMode]);

  useEffect(() => {
    const latitude = tripodPoint?.latitude ?? subjectPoint?.latitude;
    const longitude = tripodPoint?.longitude ?? subjectPoint?.longitude;
    if (latitude === undefined || longitude === undefined) return;
    const controller = new AbortController();
    void requestTimeZone(latitude, longitude, controller.signal)
      .then((resolvedTimeZone) => {
        if (resolvedTimeZone === null) return;
        const previousTimeZone = timeZoneRef.current;
        if (
          !isValidTimeZone(resolvedTimeZone) ||
          resolvedTimeZone === previousTimeZone
        ) return;
        // タイムゾーン応答を待っている間に時間軸が動いた場合も、その瞬間の
        // 最新時刻を変換する。リクエスト開始時の古い時刻で上書きしない。
        const absoluteTime = dateFromZonedDateTimeLocal(
          dateTimeLocalRef.current,
          previousTimeZone
        );
        if (!Number.isNaN(absoluteTime.getTime())) {
          const localized = zonedDateTimeLocalFromDate(
            absoluteTime,
            resolvedTimeZone
          );
          dateTimeLocalRef.current = localized;
          setDateTimeLocal(localized);
        }
        timeZoneRef.current = resolvedTimeZone;
        setTimeZone(resolvedTimeZone);
      })
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        console.warn("撮影地点のタイムゾーンを取得できませんでした", error);
        showUserNotice({
          key: "timezone-fallback",
          tone: "warning",
          message: "撮影地点の時刻設定を取得できなかったため、現在のタイムゾーンをそのまま使用しています。",
        });
      });

    return () => controller.abort();
    // タイムゾーン検索は地点が変わった時だけ行い、日時スクロールでは再取得しない。
  }, [
    subjectPoint?.latitude,
    subjectPoint?.longitude,
    tripodPoint?.latitude,
    tripodPoint?.longitude,
    showUserNotice,
  ]);

  useEffect(() => {
    saveToLocalStorage(
      "ksg-celestial-visibility",
      JSON.stringify(celestialVisibility)
    );
  }, [celestialVisibility]);

  useEffect(() => {
    saveToLocalStorage(
      "ksg-celestial-datetime",
      dateTimeLocal
    );
  }, [dateTimeLocal]);

  // 2026-10-07: 起動時に前回の被写体ピン・三脚ピンを復元する。
  // ピンは3D地図(Cesium)上の実体を伴うので、地図の準備ができてから1回だけ行う。
  // 共有リンクからの取り込み中や、復元前に利用者が既にピンを置いた場合は復元しない。
  const [lastSessionRestoreDone, setLastSessionRestoreDone] = useState(false);
  useEffect(() => {
    if (lastSessionRestoreDone || !mapReady) return;
    const viewer = mapViewerRef.current;
    if (!viewer || viewer.isDestroyed()) return;
    const session = loadLastSession();
    if (!sharedImportPayload && !subjectPoint && !tripodPoint) {
      const saved = session.subject;
      const subject = saved
        ? setSubjectPinFromPosition(
            viewer,
            Cartesian3.fromDegrees(saved.longitude, saved.latitude, saved.height),
            saved.label,
            saved
          )
        : null;
      if (subject) setSubjectPoint(subject);
      if (session.tripod) {
        const tripod = setTripodPin(
          viewer,
          Cartesian3.fromDegrees(session.tripod.longitude, session.tripod.latitude, session.tripod.height),
          session.tripod
        );
        setTripodPoint(tripod);
      }
      if (subject && session.tripod) {
        const tripod = session.tripod;
        // プロジェクト読込時と同じく、保存済みの被写体〜三脚距離を最初の三脚探索の
        // ヒントにする（ヒントが無いと全距離の走査になり、起動直後の地形取得が増える）。
        const savedDistanceMeters = calculateKarneyLineMetrics(tripod, subject).distanceMeters;
        tripodCandidatesRef.current = (Object.keys(celestialVisibility) as CelestialBodyId[])
          .filter((id) => celestialVisibility[id])
          .map((id) => ({
            id,
            label: "",
            latitude: tripod.latitude,
            longitude: tripod.longitude,
            height: tripod.height,
            distanceMeters: savedDistanceMeters,
            solutionType: "aligned",
          }));
        tripodHintSubjectRef.current = { latitude: subject.latitude, longitude: subject.longitude };
      }
    }
    setLastSessionRestoreDone(true);
  }, [
    lastSessionRestoreDone,
    mapReady,
    sharedImportPayload,
    subjectPoint,
    tripodPoint,
    celestialVisibility,
  ]);

  // 復元が済むまでは保存しない（起動直後の「ピンなし」で前回の保存を上書きしないため）。
  useEffect(() => {
    if (!lastSessionRestoreDone) return;
    saveLastSessionPins(timeZone, subjectPoint, tripodPoint);
  }, [lastSessionRestoreDone, timeZone, subjectPoint, tripodPoint]);

  useEffect(() => {
    const viewer = mapViewerRef.current;
    if (
      !mapReady ||
      !viewer ||
      viewer.isDestroyed() ||
      !tripodPoint ||
      celestialOcclusionDirections.length === 0
    ) {
      setCelestialOcclusion({});
      return;
    }
    if (timelineInteracting) {
      // スクロール中は座標描画を優先し、地形・建物の詳細判定は停止後に行う。
      setCelestialOcclusion({});
      return;
    }
    const controller = new AbortController();
    let cancelled = false;
    const enabledPoints = celestialOcclusionDirections.filter(
      (point) => celestialVisibility[point.id]
    );
    const checkingEntries = Object.fromEntries(
      enabledPoints.map((point) => [point.id, checkingCelestialOcclusion()])
    ) as CelestialOcclusionMap;
    // 判定中は旧時刻の結果を捨てるが、未検証を遮蔽確定として天体円盤を隠さない。
    setCelestialOcclusion(checkingEntries);
    const timer = window.setTimeout(() => {
      void prepareCelestialLineOfSightObserver(
        viewer,
        tripodPoint,
        cameraSettings.lensCenterHeightMeters,
        controller.signal
      ).then(async (observer) => {
        const updatePointOcclusion = (
          pointId: keyof CelestialVisibility,
          result: CelestialOcclusion
        ) => {
          if (cancelled || controller.signal.aborted) return;
          setCelestialOcclusion((current) => ({
            ...current,
            [pointId]: result,
          }));
        };
        beginOperationTag("evaluateCelestialLineOfSight");
        await Promise.all(enabledPoints.map(async (point) => {
          const result = await evaluateCelestialLineOfSight(
            viewer,
            observer,
            point,
            controller.signal,
            (demResult) => updatePointOcclusion(point.id, demResult),
            thirdDimensionSourceForAccuracyMode(precisionSettings.accuracyMode)
          );
          updatePointOcclusion(point.id, result);
        }));
        endOperationTag("evaluateCelestialLineOfSight");
      }).catch((error: unknown) => {
        if (isAbortError(error)) return;
        console.warn("天体の地形・建物遮蔽を検証できませんでした", error);
        if (!cancelled) {
          const message = error instanceof Error
            ? error.message
            : "遮蔽判定の準備に失敗しました";
          setCelestialOcclusion(Object.fromEntries(
            enabledPoints.map((point) => [
              point.id,
              failedCelestialOcclusion(message),
            ])
          ));
          // プレビュー画面へのポップアップ表示は行わない。判定が完了しな
          // かった天体は、未検証（失敗）状態として円盤を通常表示のまま
          // 扱う（isCelestialOcclusionConfirmedHiddenがfailed状態を隠れ
          // 確定としないため、静かにフォールバックする）。
        }
      });
    }, 150);
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [
    mapReady,
    tripodPoint,
    celestialOcclusionDirections,
    celestialVisibility,
    cameraSettings.lensCenterHeightMeters,
    timelineInteracting,
    occlusionRetrySequence,
    precisionSettings.accuracyMode,
    showUserNotice,
  ]);

  useEffect(() => {
    const viewer = mapViewerRef.current;
    if (
      !mapReady ||
      !viewer ||
      viewer.isDestroyed() ||
      !tripodPoint ||
      !celestialVisibility.milkyWay ||
      milkyWayPath.length === 0 ||
      timelineInteracting
    ) {
      setMilkyWayLineOfSight({});
      return;
    }

    const controller = new AbortController();
    let cancelled = false;
    setMilkyWayLineOfSight({});
    const timer = window.setTimeout(() => {
      void prepareCelestialLineOfSightObserver(
        viewer,
        tripodPoint,
        cameraSettings.lensCenterHeightMeters,
        controller.signal
      ).then(async (observer) => {
        const pathVisibility: Partial<Record<number, boolean>> = {};
        const visibleIndexes = milkyWayPath.flatMap((point, index) =>
          point.visibleInFrame ? [index] : []
        );
        // 帯の中心と両端を検証する。判定中・失敗・僅差は遮蔽確定にしない。
        for (let offset = 0; offset < visibleIndexes.length; offset += 2) {
          const batch = visibleIndexes.slice(offset, offset + 2);
          const batchResults = await Promise.all(batch.map(async (index) => {
            const point = milkyWayPath[index];
            const directions = [
              {
                azimuthDegrees: point.azimuthDegrees,
                altitudeDegrees: point.altitudeDegrees,
              },
              {
                azimuthDegrees: point.northEdgeAzimuthDegrees,
                altitudeDegrees: point.northEdgeAltitudeDegrees,
              },
              {
                azimuthDegrees: point.southEdgeAzimuthDegrees,
                altitudeDegrees: point.southEdgeAltitudeDegrees,
              },
            ];
            const checks = await Promise.all(directions.map((direction) =>
              evaluateCelestialLineOfSight(
                viewer,
                observer,
                direction,
                controller.signal,
                undefined,
                thirdDimensionSourceForAccuracyMode(precisionSettings.accuracyMode)
              )
            ));
            const confirmedHidden = checks.some(
              isCelestialOcclusionConfirmedHidden
            );
            const failed = checks.some(
              (check) => check.verificationState === "failed"
            );
            return [index, failed ? undefined : !confirmedHidden] as const;
          }));
          if (cancelled || controller.signal.aborted) return;
          for (const [index, isVisible] of batchResults) {
            if (isVisible === undefined) delete pathVisibility[index];
            else pathVisibility[index] = isVisible;
          }
          setMilkyWayLineOfSight({ ...pathVisibility });
        }
      }).catch((error: unknown) => {
        if (isAbortError(error)) return;
        console.warn("天の川の地形・建物遮蔽を検証できませんでした", error);
        if (!cancelled) setMilkyWayLineOfSight({});
      });
    }, 150);

    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [
    mapReady,
    tripodPoint,
    celestialVisibility.milkyWay,
    milkyWayPath,
    cameraSettings.lensCenterHeightMeters,
    precisionSettings.accuracyMode,
    timelineInteracting,
    occlusionRetrySequence,
  ]);

  useEffect(() => {
    const viewer = mapViewerRef.current;
    if (!mapReady || !viewer || viewer.isDestroyed()) return;
    // 2Dで3D読込より先に配置したピンも、Viewer準備完了時に同じ座標へ同期する。
    if (subjectPoint) {
      setSubjectPinFromPosition(
        viewer,
        Cartesian3.fromDegrees(
          subjectPoint.longitude,
          subjectPoint.latitude,
          subjectPoint.height
        ),
        subjectPoint.label,
        subjectPoint
      );
    }
    if (tripodPoint) {
      setTripodPin(
        viewer,
        Cartesian3.fromDegrees(
          tripodPoint.longitude,
          tripodPoint.latitude,
          tripodPoint.height
        ),
        tripodPoint
      );
    }
  }, [mapReady, subjectPoint, tripodPoint]);

  useEffect(() => () => {
    if (foregroundTerrainTimerRef.current !== null) {
      window.clearTimeout(foregroundTerrainTimerRef.current);
    }
    foregroundTerrainRequestRef.current += 1;
  }, []);

  useEffect(() => {
    if (mapTool !== "pin") return;
    function handleOutsidePointer(event: PointerEvent) {
      if (!(event.target instanceof Node)) return;
      if (pinToolButtonRef.current?.contains(event.target)) return;
      if (pinDrawerRef.current?.contains(event.target)) return;
      stopAllEditModes();
      setMapTool("none");
    }
    document.addEventListener("pointerdown", handleOutsidePointer);
    return () => document.removeEventListener("pointerdown", handleOutsidePointer);
  }, [mapTool]);

  useEffect(() => {
    // 2026-09-04追記: 3D地図表示中に「プレビューを同時表示」がONの間は、
    // 地図操作と競合しない専用の2つ目のViewer（previewSecondaryViewerRef）
    // を使ってプレビューを撮影する。OFFの間は従来どおり一時停止する。
    const dualActive = mapDisplayMode === "3d" && previewDualViewerActive;
    const viewer = mapDisplayMode === "3d"
      ? (dualActive ? previewSecondaryViewerRef.current : null)
      : mapViewerRef.current;
    const previewCanvas = previewCanvasRef.current;

    // 時刻操作中は風景Canvasを再撮影せず、軽量な天体DOMだけを追従させる。
    // 既存の高精細化タイマーもeffect cleanupで止め、操作停止後に再開する。
    if (timelineInteracting) return;

    // 2026-10-09: 自由ビューモード中は、同じViewerのカメラを自由ビューが使っているため
    // プレビュー撮影（カメラ移動を伴う）を止める。閉じるとこのeffectが再実行され、
    // 従来どおり三脚→被写体のプレビューを撮り直す。
    if (freeViewOpen) return;

    // 2026-09-02追記: 画面下部の地図を3D表示にしている間（Googleタイル
    // モード等を対話的に見る、プレビューと同じCesiumインスタンスを共有）
    // は、ユーザーが自由にカメラを操作しているため、プレビュー側が同じ
    // カメラを勝手に動かして撮影すると操作と競合する。3D表示中かつ
    // 同時表示OFFの間はプレビュー更新を一時停止する（2D表示へ戻すか
    // 同時表示をONにすれば自動的に再開する）。
    if (mapDisplayMode === "3d" && !dualActive) {
      setPreviewStatus("地図を3D表示中はプレビューを一時停止しています");
      return;
    }

    if (mapDisplayMode === "3d" && dualActive && !previewSecondaryViewerReady) {
      setPreviewStatus(previewSecondaryViewerStatus || "プレビュー用の3Dデータを読み込み中…");
      return;
    }

    if (
      !mapReady ||
      !viewer ||
      viewer.isDestroyed() ||
      !previewCanvas ||
      !tripodPoint ||
      !subjectPoint
    ) {
      if (!tripodPoint || !subjectPoint) {
        setPreviewStatus("三脚ピンと被写体点を設定してください");
      }
      return;
    }

    const jobId = ++previewJobRef.current;
    let cancelled = false;
    const previewAbortController = new AbortController();
    const timers: number[] = [];

    type CameraSignature = { position: Cartesian3; direction: Cartesian3 };
    const cameraSignature = (): CameraSignature => ({
      position: Cartesian3.clone(viewer.camera.positionWC),
      direction: Cartesian3.clone(viewer.camera.directionWC),
    });
    const sameCamera = (a: CameraSignature, b: CameraSignature): boolean =>
      Cartesian3.distanceSquared(a.position, b.position) < 0.0001 &&
      Cartesian3.distanceSquared(a.direction, b.direction) < 1e-12;
    const mapCameraAtSchedule = cameraSignature();

    const updatePreview = (label: string, tileWaitTimeoutMs: number) => {
      const render = async (): Promise<boolean> => {
        if (cancelled || jobId !== previewJobRef.current) return true;
        try {
          setPreviewStatus(label);
          const tilesFullyLoaded = await captureTripodPreview(
            viewer,
            previewCanvas,
            tripodPoint,
            subjectPoint,
            cameraSettings,
            calculationMode,
            previewViewCorrection,
            false,
            previewAbortController.signal,
            tileWaitTimeoutMs,
            // 2D表示中のViewerと、3D同時表示用の第2Viewerはどちらも
            // プレビュー専用。撮影後に別カメラへ戻さず、次回の同条件更新で
            // タイルとLODをそのまま再利用する。
            false
          );

          if (!cancelled && jobId === previewJobRef.current) {
            setPreviewStatus("三脚視点プレビュー");
          }
          return tilesFullyLoaded;
        } catch (error) {
          if (isAbortError(error)) return true;
          console.error("プレビュー生成エラー:", error);
          const message = toUserFacingErrorMessage(error, "preview");
          if (!cancelled && jobId === previewJobRef.current) {
            setPreviewStatus(message);
            showUserNotice({
              key: "preview-render",
              tone: "error",
              message,
              diagnosticDetail: buildDiagnosticDetail("三脚視点プレビュー", error, {
                三脚緯度: tripodPoint?.latitude,
                三脚経度: tripodPoint?.longitude,
                三脚楕円体高m: tripodPoint?.ellipsoidalHeightMeters ?? tripodPoint?.height,
                三脚標高m: tripodPoint?.orthometricHeightMeters,
                三脚geoidm: tripodPoint?.geoidHeightMeters,
                三脚高度ソース: tripodPoint?.heightSource,
                被写体緯度: subjectPoint?.latitude,
                被写体経度: subjectPoint?.longitude,
                被写体楕円体高m: subjectPoint?.ellipsoidalHeightMeters ?? subjectPoint?.height,
                被写体標高m: subjectPoint?.orthometricHeightMeters,
                被写体geoidm: subjectPoint?.geoidHeightMeters,
                被写体高度ソース: subjectPoint?.heightSource,
                焦点距離mm: cameraSettings.focalLengthMm,
                カメラ高m: cameraSettings.lensCenterHeightMeters,
                計算モード: calculationMode,
                補正方位角度: previewViewCorrection.azimuthDegrees,
                補正仰角度: previewViewCorrection.altitudeDegrees,
              }),
              actionLabel: "再試行",
              onAction: () => setPreviewRetrySequence((current) => current + 1),
            });
          }
          // エラー時は「再試行」ボタンでの手動再実行に任せ、3.2秒後の
          // 自動最終更新では同じ失敗を繰り返させない。
          return true;
        }
      };

      const scheduled = previewRenderQueueRef.current.then(render, render);
      previewRenderQueueRef.current = scheduled.then(
        () => undefined,
        () => undefined
      );
      return scheduled;
    };

    const firstPassFullyLoaded = updatePreview(
      "プレビュー生成中…",
      PREVIEW_INITIAL_TILE_WAIT_TIMEOUT_MS
    );
    void firstPassFullyLoaded;

    // Preview視点で追加タイルが読み込まれた後に最終高精細描画を1回だけ行う。
    // 従来は1.2秒/3.2秒の2回再撮影していたが、1.2秒時点の中間画像は
    // 3.2秒時点で必ず置き換えられるため、最終画質・座標計算を変えずに省略する。
    // 2026-09-01追記: 1回目の撮影で全タイルが揃っていた場合（キャッシュ済み等）は
    // 3.2秒待つ意味がないため、その場合は最終更新そのものをスキップして
    // プレビュー確定までの体感時間を短縮する。
    timers.push(
      window.setTimeout(() => {
        void firstPassFullyLoaded.then((tilesFullyLoaded) => {
          if (cancelled || jobId !== previewJobRef.current) return;
          if (tilesFullyLoaded) return;
          const current = cameraSignature();
          if (sameCamera(current, mapCameraAtSchedule)) {
            // 予約後にメイン3Dカメラが動いていなければ従来どおり3.2秒で最終更新。
            void updatePreview(
              "プレビュー最終更新中…",
              PREVIEW_REFINEMENT_TILE_WAIT_TIMEOUT_MS
            );
            return;
          }

          // 3.2秒の待機中にユーザーがパン/ズームした場合、操作中へ強制描画を
          // 割り込ませない。カメラが700ms連続で静止してから最終高精細更新を
          // 1回だけ実施するので、最終画質は維持したまま操作時のカクつきを避ける。
          let previous = current;
          const waitForCameraIdle = () => {
            if (cancelled || jobId !== previewJobRef.current) return;
            const next = cameraSignature();
            if (sameCamera(previous, next)) {
              void updatePreview(
                "プレビュー最終更新中…",
                PREVIEW_REFINEMENT_TILE_WAIT_TIMEOUT_MS
              );
              return;
            }
            previous = next;
            timers.push(window.setTimeout(waitForCameraIdle, 700));
          };
          timers.push(window.setTimeout(waitForCameraIdle, 700));
        });
      }, 3200)
    );

    return () => {
      cancelled = true;
      previewAbortController.abort();
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [
    mapReady,
    tripodPoint,
    subjectPoint,
    cameraSettings,
    previewFrameMode,
    previewViewCorrection,
    calculationMode,
    timelineInteracting,
    previewRetrySequence,
    showUserNotice,
    mapDisplayMode,
    previewDualViewerActive,
    previewSecondaryViewerReady,
    previewSecondaryViewerStatus,
    freeViewOpen,
  ]);

  function stopPlacementMode() {
    placementModeRef.current = "none";
    setSubjectPlacementActive(false);
    setTripodPlacementActive(false);
    setForegroundPlacementActive(false);
  }

  function stopAllEditModes() {
    stopPlacementMode();
    setPreviewSubjectPicking(false);
    if (mapMeasuring) {
      setMapMeasuring(false);
      setMapMeasureStart(null);
      setMapMeasureDistanceMeters(null);
    }
  }

  /**
   * 地図クリックで即配置せず、確認ダイアログ（高度オフセット入力つき）を挟む。
   * commitには「はい」が押された後の実際の高度解決・ピン確定処理を渡す。
   */
  // 2D地図に出す仮のピン: 直接タップの三脚、または配置モードでタップして確定待ちの地点。
  const pendingPin2d = useMemo(() => {
    if (directTapPendingPin) return directTapPendingPin;
    if (pendingPlacement?.coordinates && pendingPlacement.kind !== "person") {
      return { kind: pendingPlacement.kind, ...pendingPlacement.coordinates };
    }
    return null;
  }, [directTapPendingPin, pendingPlacement]);

  function openPlacementConfirm(
    kind: "subject" | "tripod" | "person",
    commit: (offsetMeters: number) => Promise<void>,
    coordinates?: { latitude: number; longitude: number }
  ): void {
    setPendingPlacement({ kind, commit, coordinates });
    setPendingPlacementOffsetMeters(0);
    setPendingPlacementError(null);
    setPendingPlacementBusy(false);
  }

  function cancelPendingPlacement(): void {
    setPendingPlacement(null);
    setPendingPlacementError(null);
    setPendingPlacementBusy(false);
  }

  async function confirmPendingPlacement(): Promise<void> {
    if (!pendingPlacement) return;
    const offsetMeters = Number.isFinite(pendingPlacementOffsetMeters)
      ? pendingPlacementOffsetMeters
      : 0;
    setPendingPlacementBusy(true);
    setPendingPlacementError(null);
    try {
      await pendingPlacement.commit(offsetMeters);
      setPendingPlacement(null);
      setPendingPlacementBusy(false);
      stopPlacementMode();
    } catch (error) {
      console.warn("配置を確定できませんでした", error);
      // 利用者向けに書かれた文言（高さの解決・入力値の検証）だけをそのまま表示する。
      // それ以外の内部のエラー文は画面に出さない（上の console.warn にだけ残す）。
      setPendingPlacementError(
        (error instanceof HeightResolutionError || error instanceof ValidationError) && error.message
          ? error.message
          : "高度を取得できませんでした。通信状態を確認して再試行するか、キャンセルしてください"
      );
      setPendingPlacementBusy(false);
    }
  }

  function subjectPlacedMessage(point: GroundPoint): string {
    return `${point.label}を被写体として表示しました`;
  }

  async function resolveSearchSubject(
    latitude: number,
    longitude: number,
    label: string,
    sharedGroundPointPromise?: Promise<GroundPoint>,
    providedSurfaceHint?: SpotSubjectSurfaceHint,
    signal?: AbortSignal
  ): Promise<GroundPoint> {
    // 検索・URL・座標入力では、DEM（地面）確定・建物屋根面への合わせ込み・
    // OSM高さ推定の3つを並行して行う（互いに入力の緯度経度だけから独立に
    // 求まるため、直列に待つ必要がない）。標準モードは表示用に読み込まれて
    // いるPLATEAU建物へclampToHeightMostDetailed（Cesium標準の表面クランプ
    // API。手動3Dタップと同じ方式）を1回のバッチ呼び出しで通す。Googleタイル
    // モードはその形状データを規約上読み取れないため、この判定専用に完全
    // 透明なPLATEAU建物を別途読み込んでから同じ判定を行う（画面の見た目は
    // Googleタイルのまま）。建物が無い・検証できない場合は、DEM地面の値の
    // まま変更しない。
    const viewer = mapViewerRef.current;
    const surfaceHint = providedSurfaceHint ?? subjectSurfaceHintForSpotLocation({
      latitude,
      longitude,
      label,
    });
    // スポット検索では同じ座標の「被写体地表」と「被写体高さ解決」が同時に
    // 必要になる。呼び出し側から同一Promiseを渡せるようにして、同じDEM取得を
    // 二重発行しない。精度・計算値は変えず、通信失敗点だけを減らす。
    const groundPointPromise = sharedGroundPointPromise ??
      resolveGroundPoint(latitude, longitude, label);

    // 内蔵カタログ等で検証済みの高さがある構造物は、正確なDEM地表へその高さを
    // 加えれば頂上が一意に決まる。PLATEAU/OSMは同じ高さを再確認するだけで最大
    // 6秒の外部待ちになるため、この経路では起動すらしない。地表DEMとジオイドは
    // 従来どおり解決するので、頂上座標の精度と「地上へ置かない」保証は維持する。
    if (
      surfaceHint.requireStructureRoof &&
      Number.isFinite(surfaceHint.knownStructureHeightMeters) &&
      (surfaceHint.knownStructureHeightMeters as number) >= MIN_STRUCTURE_CLEARANCE_METERS
    ) {
      const groundPoint = await groundPointPromise;
      if (signal?.aborted) throw new DOMException("検索中止", "AbortError");
      return selectSubjectSurfacePoint({
        groundPoint,
        roofPoint: null,
        osmPoint: null,
        requireStructureRoof: true,
        knownStructureHeightMeters: surfaceHint.knownStructureHeightMeters,
        label,
      });
    }
    const roofPointPromise: Promise<GroundPoint | null> = (async () => {
      if (!viewer || viewer.isDestroyed()) return null;
      try {
        return await resolvePlateauRoofGroundPoint(viewer, latitude, longitude, label, signal);
      } catch (error) {
        console.warn("被写体地点の建物屋根への合わせ込みに失敗しました", error);
        return null;
      }
    })();
    // 2026-08-29追記: 東京タワー等では、探索座標の近傍（塔の脚元にある
    // 低層のフットタウン等の別建物）にPLATEAUの建物データが存在するため、
    // roofPointがnullにならず、しかし塔本体よりずっと低い高さで「見つかって
    // しまう」ことがあった。以前はroofPointが非nullなら即採用していたため、
    // OSM高さ推定（findOsmSubjectHeightHint）が一度も実行されず、
    // 「タワーの根元（正確には隣接する低い建物の屋上）」にピンが立つ不具合が
    // 残っていた。roofPointの有無で早期returnせず、OSM高さ推定も必ず
    // 並行して取得し、両方が得られた場合はより高い（＝構造物の本体をより
    // よく捉えている可能性が高い）方を採用するよう修正する。
    const osmInspectionPromise = withAbortableTimeout(
      (requestSignal) => inspectOsmSubjectSurface(
        latitude,
        longitude,
        label,
        requestSignal
      ),
      6_000,
      `${label}のOSM建物情報取得がタイムアウトしました`,
      signal
    ).catch((error) => {
      if (signal?.aborted || isAbortError(error)) throw error;
      console.warn("被写体地点のOSM高さ推定に失敗しました", error);
      return { isStructure: false, heightHint: null };
    });
    // 2026-10-10: OSMの結果を待たなくても答えが変わらない場合は、待たずに進む。
    // 保存済みスポット（dynamicHeightPriority）は「屋根の実測 → 無ければOSM」の順で
    // 採用するので、屋根の実測が得られた時点でOSMは使われない。その場合に限り、
    // 最大6秒のOSM待ちを省く。採用する高さの優先順位は変えていない。
    // 3つの取得は従来どおり同時に開始している（待つ対象だけを減らす）。
    const [groundPoint, firstRoofPoint] = await Promise.all([
      groundPointPromise,
      roofPointPromise,
    ]);
    if (signal?.aborted) throw new DOMException("検索中止", "AbortError");
    const roofDecidesAlone = (() => {
      if (!surfaceHint.dynamicHeightPriority || !firstRoofPoint) return false;
      if (
        ellipsoidalHeightMeters(firstRoofPoint) - ellipsoidalHeightMeters(groundPoint) <
        MIN_STRUCTURE_CLEARANCE_METERS
      ) return false;
      try {
        // 屋根だけで「建物の頂上」として成立するか（OSMが建物と判定した場合と同じ条件で確認）。
        selectSubjectSurfacePoint({
          groundPoint,
          roofPoint: firstRoofPoint,
          osmPoint: null,
          requireStructureRoof: true,
          label,
        });
        return true;
      } catch {
        return false;
      }
    })();
    if (roofDecidesAlone) void osmInspectionPromise.catch(() => undefined);
    const osmInspection = roofDecidesAlone
      ? { isStructure: false, heightHint: null }
      : await osmInspectionPromise;
    if (signal?.aborted) throw new DOMException("検索中止", "AbortError");
    const osmPoint = osmInspection.heightHint
      ? applyOsmSubjectHeightHint(groundPoint, osmInspection.heightHint, label)
      : null;
    const requireStructureRoof = surfaceHint.requireStructureRoof || osmInspection.isStructure;
    const select = (roofPoint: GroundPoint | null) => {
      // Dynamic Spotの高さ出典優先順位はPLATEAU実測→OSM height/levels。
      // Static Landmarkの既知公式値は上の早期returnで既に確定している。
      // 既存Staticの未確認地点だけは従来の候補比較を維持する。
      const roofClearance = roofPoint
        ? ellipsoidalHeightMeters(roofPoint) - ellipsoidalHeightMeters(groundPoint)
        : Number.NEGATIVE_INFINITY;
      const priorityRoof = surfaceHint.dynamicHeightPriority && roofPoint &&
        roofClearance >= MIN_STRUCTURE_CLEARANCE_METERS
        ? roofPoint
        : null;
      const osmClearance = osmPoint
        ? ellipsoidalHeightMeters(osmPoint) - ellipsoidalHeightMeters(groundPoint)
        : Number.NEGATIVE_INFINITY;
      const priorityOsm = surfaceHint.dynamicHeightPriority && !priorityRoof &&
        osmPoint && osmClearance >= MIN_STRUCTURE_CLEARANCE_METERS
        ? osmPoint
        : surfaceHint.dynamicHeightPriority ? null : osmPoint;
      const selected = selectSubjectSurfacePoint({
        groundPoint,
        roofPoint: surfaceHint.dynamicHeightPriority ? priorityRoof : roofPoint,
        osmPoint: priorityOsm,
        requireStructureRoof,
        knownStructureHeightMeters: surfaceHint.dynamicHeightPriority && (priorityRoof || priorityOsm)
          ? undefined
          : surfaceHint.knownStructureHeightMeters,
        label,
      });
      if (selected.subjectSurfaceTarget !== "structure-roof") return selected;
      const measuredHeight = ellipsoidalHeightMeters(selected) - ellipsoidalHeightMeters(groundPoint);
      return {
        ...selected,
        structureHeightMeters: Number.isFinite(selected.structureHeightMeters)
          ? selected.structureHeightMeters
          : measuredHeight >= MIN_STRUCTURE_CLEARANCE_METERS ? measuredHeight : undefined,
      };
    };
    // 2026-09-29: 登録スポットは「登録座標＋高さ」で定義する。屋根/OSMは高さだけを
    // 提供し、水平位置は登録座標に固定する（計算済み三脚候補データを常に引ける）。
    // 高さを確定できない場合は学習済み高さだけを代替に使い、地表へは置かない。
    const registeredLandmark = registeredLandmarkAtExactPoint(latitude, longitude);
    const registeredAnchor = registeredLandmark
      ? { name: registeredLandmark.name, latitude: registeredLandmark.latitude, longitude: registeredLandmark.longitude }
      : null;
    const finalize = (point: GroundPoint): GroundPoint => {
      if (!registeredAnchor || point.subjectSurfaceTarget !== "structure-roof") return point;
      rememberStructureHeight(registeredAnchor, groundPoint, point);
      return anchorToRegisteredCoordinates(point, groundPoint);
    };
    try {
      return finalize(select(firstRoofPoint));
    } catch (error) {
      if (!(error instanceof SubjectRoofResolutionError)) throw error;
      // 高さ未登録の建物で初回PLATEAU読込が間に合わなかった場合だけ、
      // 描画要求後にもう一度屋根を探索する。既知高さを持つ建物・塔は通信に
      // 依存せず上で確定済みなので、この追加待ちは発生しない。
      if (viewer && !viewer.isDestroyed()) {
        viewer.scene.requestRender();
        const retryRoofPoint = await resolvePlateauRoofGroundPoint(
          viewer,
          latitude,
          longitude,
          label,
          signal
        );
        if (signal?.aborted) throw new DOMException("検索中止", "AbortError");
        try {
          return finalize(select(retryRoofPoint));
        } catch (retryError) {
          if (!(retryError instanceof SubjectRoofResolutionError)) throw retryError;
        }
      }
      if (registeredAnchor) {
        console.warn(`${label}の頂上高度をPLATEAU/OSMで確定できないため、学習済み高さを確認します`);
        try {
          return resolveRegisteredStructureWithoutLiveHeight(registeredAnchor, groundPoint, label);
        } catch (learnedError) {
          if (!(learnedError instanceof SubjectRoofResolutionError)) throw learnedError;
        }
      }
      // 2026-10-09変更: 高さがわからない建物・塔は、地上に被写体ピンを置き、その旨を
      // 通知する。以前は「地上には置かない」として処理を中止していたが、通信が良好でも
      // ピンを置けず、しかも画面には通信エラーとして表示されていた（内部メッセージに
      // 「通信状態」という語が含まれ、一律の通信エラー文言へ置き換えられていたため）。
      // 高さを推測で補うことはしない。置いたピンは「地表」として扱い、建物の頂上と
      // して保存しない（次に選び直したときは、もう一度高さの確認を試みる）。
      return placeSubjectOnGroundBecauseHeightUnknown(groundPoint, label);
    }
  }

  function placeSubjectOnGroundBecauseHeightUnknown(groundPoint: GroundPoint, label: string): GroundPoint {
    const shortLabel = label.split(/[,、]/u)[0]?.trim() || "この地点";
    // 通知は×ボタンでいつでも閉じられる（一定時間でも自動的に消える）。
    showUserNotice({
      key: "subject-height-unknown",
      tone: "warning",
      message: `「${shortLabel}」の高さを確認できなかったため、地上に被写体ピンを置きました（建物・塔の頂上の位置ではありません）。`,
    });
    return {
      ...groundPoint,
      label,
      subjectSurfaceTarget: "terrain",
      structureHeightMeters: undefined,
    };
  }

  function dynamicHeightProvenance(
    location: ResolvedSpotLocation,
    subject: GroundPoint
  ): {
    source: DynamicSpotHeightSourceType;
    status: DynamicSpotHeightStatus;
    url: string | null;
    label: string | null;
  } {
    if (location.dynamicSpot) {
      return {
        source: location.dynamicSpot.heightSourceType,
        status: location.dynamicSpot.heightStatus,
        url: location.dynamicSpot.heightSourceUrl,
        label: location.dynamicSpot.heightSourceLabel,
      };
    }
    if (subject.subjectSurfaceTarget !== "structure-roof") {
      return { source: "unknown", status: "unknown", url: null, label: null };
    }
    if (subject.heightSource === "3d-picked") {
      return {
        source: "plateau-measured",
        status: "measured",
        url: "https://www.mlit.go.jp/plateau/",
        label: "国土交通省PLATEAU 3D建物からの実測",
      };
    }
    if (subject.heightSource === "osm-surveyed-height") {
      return {
        source: "osm-height",
        status: "estimated",
        url: "https://www.openstreetmap.org/",
        label: "OpenStreetMap height",
      };
    }
    if (subject.heightSource === "osm-levels-estimate") {
      return {
        source: "osm-levels-estimate",
        status: "estimated",
        url: "https://www.openstreetmap.org/",
        label: "OpenStreetMap building:levels × 3m",
      };
    }
    return {
      source: location.heightSourceType ?? "unknown",
      status: location.heightStatus ?? "unknown",
      url: location.heightSourceUrl ?? null,
      label: location.heightSourceLabel ?? null,
    };
  }

  async function hydrateCompletedDynamicSpot(
    spot: DynamicSpotRecord,
    subject: GroundPoint,
    signal: AbortSignal
  ): Promise<boolean> {
    if (dynamicSpotHydratingRef.current.has(spot.coordinateKey)) return true;
    dynamicSpotHydratingRef.current.add(spot.coordinateKey);
    setDynamicSpotUi({ spot, phase: "syncing-device", message: "完成データを端末へ保存しています" });
    try {
      const result = await backfillBearingProfiles({
        subjectId: idFor(subject),
        subjectPoint: subject,
        cameraSettings,
        signal,
        maxDistanceMeters: 10_000,
        bearingsOverride: Array.from({ length: 360 }, (_, bearing) => bearing),
        preferPrecomputed: true,
        allowDirectFallback: false,
        onProgress: (progress) => {
          if (signal.aborted) return;
          setDynamicSpotUi({
            spot,
            phase: "syncing-device",
            message: `完成データを端末へ保存中 ${progress.completedSteps}/${progress.totalSteps}方位`,
          });
        },
      });
      if (signal.aborted || result.failedBearings > 0 || result.storageWriteFailures > 0) return false;
      const subjectId = idFor(subject);
      enableBearingProfile(subjectId, spot.name);
      setDownloadedSpotData(upsertDownloadedSpotData({
        subjectId,
        label: spot.name,
        latitude: spot.latitude,
        longitude: spot.longitude,
        downloadedAtIso: new Date().toISOString(),
        status: "complete",
        profilePoints: result.profilePoints,
        highPrecisionPoints: result.highPrecisionPoints,
        demTileCount: result.demTileCount,
        demTileBytes: result.demTileBytes,
        subjectSurfaceTarget: spot.subjectSurface === "structure" ? "structure-roof" : "terrain",
        structureHeightMeters: spot.structureHeightMeters ?? undefined,
        dynamicSpotId: spot.id,
        dynamicSpotCoordinateKey: spot.coordinateKey,
        dynamicSpotProfileVersion: spot.profileVersion,
        dynamicSpotHeightSourceType: spot.heightSourceType,
        dynamicSpotHeightStatus: spot.heightStatus,
      }));
      setDynamicSpotUi({ spot, phase: "complete", message: "スポットデータ作成完了" });
      return true;
    } catch (error) {
      if (!signal.aborted) console.warn("Dynamic Spot完成データを端末へ保存できませんでした", error);
      return false;
    } finally {
      dynamicSpotHydratingRef.current.delete(spot.coordinateKey);
    }
  }

  async function followDynamicSpotGeneration(
    initial: DynamicSpotRecord,
    subject: GroundPoint,
    controller: AbortController
  ): Promise<void> {
    let latest = initial;
    while (!controller.signal.aborted) {
      upsertLocalDynamicSpot(latest);
      if (latest.demProfileStatus === "complete") {
        const hydrated = await hydrateCompletedDynamicSpot(latest, subject, controller.signal);
        if (!hydrated && !controller.signal.aborted) {
          setDynamicSpotUi({
            spot: latest,
            phase: "pending-pc",
            message: "完成済みデータは保持されています。接続回復後に端末保存を自動再開します",
          });
        }
        return;
      }
      const completed = latest.completedBearings ?? 0;
      const percent = Math.floor(completed / Math.max(1, latest.bearingCount) * 100);
      const terminalFailure = latest.currentStage === "failed";
      setDynamicSpotUi({
        spot: latest,
        phase: terminalFailure ? "failed" : "generating",
        message: terminalFailure
          ? "スポットデータの生成を再試行しています"
          : `スポットデータ生成中 ${completed}/${latest.bearingCount}方位 ${percent}%`,
      });
      await new Promise((resolve) => setTimeout(resolve, terminalFailure ? 10_000 : 3_000));
      if (controller.signal.aborted) return;
      const next = await readEdriveDynamicSpotStatus(
        latest.latitude,
        latest.longitude,
        controller.signal
      );
      if (next) {
        latest = next;
      } else {
        setDynamicSpotUi({
          spot: latest,
          phase: "pending-pc",
          message: "高速地形データを現在利用できません。検索と撮影計画は利用でき、接続回復後に生成を自動再開します",
        });
        await new Promise((resolve) => setTimeout(resolve, 7_000));
      }
    }
  }

  async function waitForDynamicSpotPoll(milliseconds: number, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return;
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(done, milliseconds);
      function done(): void {
        window.clearTimeout(timer);
        signal.removeEventListener("abort", done);
        resolve();
      }
      signal.addEventListener("abort", done, { once: true });
    });
  }

  /** D1待ちを失敗扱いせず、PC側が受け取った後の状態へ自動的に追従する。 */
  async function followQueuedDynamicSpotRegistration(
    input: DynamicSpotRegistrationInput,
    local: DynamicSpotRecord,
    subject: GroundPoint,
    controller: AbortController
  ): Promise<void> {
    let registerCountdown = 0;
    while (!controller.signal.aborted) {
      const status = await readEdriveDynamicSpotStatus(
        local.latitude,
        local.longitude,
        controller.signal
      );
      if (status) {
        await followDynamicSpotGeneration(status, subject, controller);
        return;
      }
      // キュー自体が一時的に使えなかった場合にも、接続回復後に登録されるよう
      // 60秒ごとに同じ冪等な登録を再送する。生成と再試行の所有者はPC側のまま。
      if (registerCountdown <= 0) {
        const outcome = await registerEdriveDynamicSpotDetailed(input, controller.signal);
        if (outcome.spot) {
          await followDynamicSpotGeneration(outcome.spot, subject, controller);
          return;
        }
        registerCountdown = 6;
      }
      if (!controller.signal.aborted) {
        setDynamicSpotUi({
          spot: local,
          phase: "pending-pc",
          message: "スポットデータを準備しています。接続回復後に自動で続行します",
        });
      }
      registerCountdown -= 1;
      await waitForDynamicSpotPoll(10_000, controller.signal);
    }
  }

  async function ensureDynamicSpot(
    location: ResolvedSpotLocation,
    subject: GroundPoint,
    subjectGround: GroundPoint
  ): Promise<void> {
    if (location.locationSource === "static" ||
      registeredLandmarkAtExactPoint(location.latitude, location.longitude)) return;
    const surfaceHint = subjectSurfaceHintForSpotLocation(location);
    const intendedStructure = surfaceHint.requireStructureRoof ||
      location.dynamicSpot?.subjectSurface === "structure" ||
      subject.subjectSurfaceTarget === "structure-roof";
    const subjectSurface = intendedStructure ? "structure" : "terrain";
    const measuredStructureHeight = subjectSurface === "structure"
      ? subject.subjectSurfaceTarget === "structure-roof"
        ? subject.structureHeightMeters ??
          (ellipsoidalHeightMeters(subject) - ellipsoidalHeightMeters(subjectGround))
        : location.structureHeightMeters ?? null
      : 0;
    const validStructureHeight = subjectSurface === "structure" &&
      typeof measuredStructureHeight === "number" &&
      Number.isFinite(measuredStructureHeight) && measuredStructureHeight >= MIN_STRUCTURE_CLEARANCE_METERS
      ? measuredStructureHeight
      : subjectSurface === "structure" ? null : 0;
    const provenance = dynamicHeightProvenance(location, subject);
    const input: DynamicSpotRegistrationInput = {
      name: location.dynamicSpot?.name ?? location.label,
      aliases: Array.from(new Set([
        ...(location.dynamicSpot?.aliases ?? []),
        location.label,
      ])).slice(0, 20),
      latitude: location.latitude,
      longitude: location.longitude,
      category: location.category ?? location.dynamicSpot?.category ?? "unknown",
      subjectSurface,
      structureHeightMeters: validStructureHeight,
      heightSourceType: validStructureHeight === null ? "unknown" : provenance.source,
      heightSourceUrl: provenance.url,
      heightSourceLabel: provenance.label,
      heightStatus: validStructureHeight === null ? "unknown" : provenance.status,
      maxDistanceMeters: 10_000,
      bearingCount: 360,
    };
    const local = await createPendingLocalDynamicSpot(input);
    upsertLocalDynamicSpot(local);
    dynamicSpotControllerRef.current?.abort();
    const controller = new AbortController();
    dynamicSpotControllerRef.current = controller;
    setDynamicSpotUi({
      spot: local,
      phase: "generating",
      message: "スポットデータ生成を準備しています",
    });
    const registration = await registerEdriveDynamicSpotDetailed(input, controller.signal);
    if (subjectSurface === "structure" && validStructureHeight === null) {
      if (registration.spot) upsertLocalDynamicSpot(registration.spot);
      if (!controller.signal.aborted) {
        setDynamicSpotUi({
          spot: registration.spot ?? local,
          phase: "pending-pc",
          message: "構造物の高さを確認中です。確認できるまで完成扱いにしません",
        });
      }
      return;
    }
    if (!registration.spot) {
      if (!controller.signal.aborted) {
        setDynamicSpotUi({
          spot: local,
          phase: "pending-pc",
          message: registration.queued
            ? "スポットデータの作成待ちです。自動で開始します"
            : "スポットデータを準備しています。接続回復後に自動で続行します",
        });
      }
      await followQueuedDynamicSpotRegistration(input, local, subject, controller);
      return;
    }
    await followDynamicSpotGeneration(registration.spot, subject, controller);
  }

  async function rememberUnresolvedDynamicStructure(location: ResolvedSpotLocation): Promise<void> {
    if (location.locationSource === "static" ||
      registeredLandmarkAtExactPoint(location.latitude, location.longitude) ||
      location.subjectSurfaceTarget !== "structure-roof" ||
      Number.isFinite(location.structureHeightMeters)) return;
    const input: DynamicSpotRegistrationInput = {
      name: location.dynamicSpot?.name ?? location.label,
      aliases: Array.from(new Set([...(location.dynamicSpot?.aliases ?? []), location.label])).slice(0, 20),
      latitude: location.latitude,
      longitude: location.longitude,
      category: location.category ?? "unknown",
      subjectSurface: "structure",
      structureHeightMeters: null,
      heightSourceType: "unknown",
      heightSourceUrl: location.heightSourceUrl ?? null,
      heightSourceLabel: location.heightSourceLabel ?? null,
      heightStatus: "unknown",
      maxDistanceMeters: 10_000,
      bearingCount: 360,
    };
    const local = await createPendingLocalDynamicSpot(input);
    upsertLocalDynamicSpot(local);
    setDynamicSpotUi({
      spot: local,
      phase: "pending-pc",
      message: "構造物の高さを確認中です。未確認値を公式値として保存しません",
    });
    const remote = await registerEdriveDynamicSpot(input);
    if (remote) upsertLocalDynamicSpot(remote);
  }

  function currentSubjectPoint(): GroundPoint | null {
    if (subjectPoint) return subjectPoint;
    const viewer = mapViewerRef.current;
    if (!viewer || viewer.isDestroyed()) return null;
    return getSubjectPinPoint(viewer);
  }

  async function searchFromSpotScreen(
    criteria: SpotSearchCriteria,
    signal: AbortSignal,
    onProgress: (message: string, percent: number) => void
  ): Promise<SpotPresetResult[]> {
    onProgress(criteria.useCurrentSubjectPin
      ? "現在の被写体ピンから検索条件を準備しています…"
      : "スポット位置を検索しています…", 0);
    const activeSubject = currentSubjectPoint();
    if (criteria.useCurrentSubjectPin && activeSubject && !subjectPoint) {
      setSubjectPoint(activeSubject);
    }
    const location = criteria.useCurrentSubjectPin
      ? activeSubject && {
          latitude: activeSubject.latitude,
          longitude: activeSubject.longitude,
          label: activeSubject.label,
        }
      : await resolveSpotLocation(criteria.query, signal);
    if (!location) {
      throw new Error("現在の被写体ピンがありません。メイン画面で配置してください");
    }
    void rememberUnresolvedDynamicStructure(location).catch((error) => {
      if (!isAbortError(error)) console.warn("高さ未解決Dynamic Spotを保存できませんでした", error);
    });
    if (signal.aborted) throw new DOMException("検索中止", "AbortError");
    const searchTimeZone = criteria.useCurrentSubjectPin
      ? timeZone
      : await resolveSpotTimeZone(location, timeZone, signal);
    let subject: GroundPoint;
    let subjectGround: GroundPoint;
    if (criteria.useCurrentSubjectPin && activeSubject) {
      const currentGroundPromise = resolveGroundPoint(
        location.latitude,
        location.longitude,
        `${location.label} 地表`
      );
      const currentSurfaceHint = subjectSurfaceHintForSpotLocation(activeSubject);
      const needsRoofRevalidation = currentSurfaceHint.requireStructureRoof &&
        activeSubject.subjectSurfaceTarget !== "structure-roof";
      [subject, subjectGround] = await Promise.all([
        needsRoofRevalidation
          ? resolveSearchSubject(
              location.latitude,
              location.longitude,
              location.label,
              currentGroundPromise,
              currentSurfaceHint,
              signal
            )
          : Promise.resolve(activeSubject),
        currentGroundPromise,
      ]);
      if (needsRoofRevalidation) {
        setSubjectPoint(subject);
        const viewer = mapViewerRef.current;
        if (viewer && !viewer.isDestroyed()) {
          setSubjectPinFromPosition(
            viewer,
            Cartesian3.fromDegrees(subject.longitude, subject.latitude, subject.height),
            subject.label,
            subject
          );
        }
      }
    } else {
      // 同一座標のDEM取得を1本へ統合する。以前はresolveSearchSubject()内部と
      // subjectGround用で同じ地形取得を二重に走らせており、一時的な外部API障害へ
      // 当たる機会も増えていた。共有Promiseなので精度・採用値は従来と同一。
      const sharedGroundPointPromise = resolveGroundPoint(
        location.latitude,
        location.longitude,
        `${location.label} 地表`
      );
      [subject, subjectGround] = await Promise.all([
        resolveSearchSubject(
          location.latitude,
          location.longitude,
          location.label,
          sharedGroundPointPromise,
          subjectSurfaceHintForSpotLocation(location),
          signal
        ),
        sharedGroundPointPromise,
      ]);
    }
    if (signal.aborted) throw new DOMException("検索中止", "AbortError");
    void ensureDynamicSpot(location, subject, subjectGround).catch((error) => {
      if (!isAbortError(error)) console.warn("Dynamic Spotのバックグラウンド登録を開始できませんでした", error);
    });
    const preparationInput = {
      criteria,
      subject,
      baseDateIso: selectedDate.toISOString(),
      timeZone: searchTimeZone,
      lensCenterHeightMeters: cameraSettings.lensCenterHeightMeters,
      cameraSettings,
      previewAspectRatio,
      subjectGroundHeightMeters: subjectGround.height,
      calculationMode,
      viewCorrection: previewViewCorrection,
      precisionSettings,
    } as const;
    const cacheKey = spotSearchPreparationKey(preparationInput);
    const cacheState = spotSearchCacheState(cacheKey);
    onProgress(
      cacheState === "cold"
        ? "初回検索データを準備しています。初回は通常より時間がかかります。次回以降は保存済みデータを利用して高速化されます。"
        : "保存済みの検索準備データを利用しています…",
      0
    );
    const backgroundInput = {
      ...preparationInput,
      cacheState,
      cacheKey,
    } as const;

    let active: ActiveSpotSearchJob | null = null;
    try {
      // 登録完了後は画面を閉じてもサーバー側ジョブを中断しない。
      active = await startBackgroundSpotSearch(backgroundInput, signal);
      const job = await waitForBackgroundSpotSearch(
        active,
        signal,
        onProgress
      );
      return completeBackgroundSpotSearch(active, job, signal, onProgress);
    } catch (error) {
      if (
        signal.aborted ||
        (isAbortError(error))
      ) {
        throw error;
      }
      if (active) clearActiveSpotSearchJob(active);

      // Background Functionが起動しない環境でも検索不能にしない。
      // 同じ天文・測地計算を端末内で実行し、3D状態は未確認候補として利用者へ残す。
      onProgress(
        "サーバー検索を開始できないため、端末内検索へ自動的に切り替えました",
        0
      );
      const localResults = await searchSpotPresets({
        criteria,
        subject,
        baseDate: selectedDate,
        timeZone: searchTimeZone,
        cameraSettings: {
          ...cameraSettings,
          focalLengthMm: criteria.focalLengthMm,
        },
        previewAspectRatio,
        subjectGroundHeightMeters: subjectGround.height,
        calculationMode,
        signal,
        onProgress,
        lineOfSightEvaluator: async () => ({
          verificationState: "failed",
          visible: true,
          verified: false,
          terrainObstructed: false,
          photorealisticMeshObstructed: false,
          reason: "unverified",
        }),
      });
      if (cacheKey) markSpotSearchPrepared(cacheKey);
      return localResults;
    }
  }

  /**
   * バックグラウンド検索（サーバー側でDEM地形の遮蔽まで判定済み）の結果を
   * そのまま確定する。かつてはここでさらに三脚〜被写体間の建物3D遮蔽を
   * 追加確認していたが、その検証ロジックが実際には機能していない疑いが
   * あったため撤去した。遮蔽判定は地形（DEM）のみで行う。
   */
  async function completeBackgroundSpotSearch(
    active: ActiveSpotSearchJob,
    job: SpotSearchJob,
    signal: AbortSignal,
    onProgress: (message: string, percent: number) => void
  ): Promise<SpotPresetResult[]> {
    void signal;
    const results = deserializeSpotSearchResults(job.results).map((result) => ({
      ...result,
      candidate3dStatus: "disabled" as const,
    }));
    await finalizeBackgroundSpotSearch(active, results);
    if (job.input.cacheKey) markSpotSearchPrepared(job.input.cacheKey);
    const diagnosticMessage = job.progress.includes("検索診断")
      ? job.progress.slice(job.progress.indexOf("検索診断"))
      : "";
    onProgress(
      `${results.length}件を取得しました${diagnosticMessage ? `
${diagnosticMessage}
候補保持: ${results.length}件` : ""}`,
      100
    );
    return results;
  }

  async function resumeSpotSearch(
    signal: AbortSignal,
    onProgress: (message: string, percent: number) => void
  ): Promise<SpotPresetResult[] | null> {
    const active = readActiveSpotSearchJob();
    if (!active) return null;
    onProgress("バックグラウンド検索を再開しています…", 0);
    const job = await waitForBackgroundSpotSearch(active, signal, onProgress);
    return completeBackgroundSpotSearch(active, job, signal, onProgress);
  }


  async function locatePinFromSpotScreen(
    target: "subject" | "tripod",
    query: string,
    signal: AbortSignal,
    onProgress: (message: string, percent: number) => void,
    selected?: ResolvedSpotLocation
  ): Promise<void> {
    const viewer = mapViewerRef.current;
    onProgress(target === "subject" ? "被写体の位置を検索しています…" : "三脚位置を検索しています…", 0);
    // 2026-10-08: 候補一覧から選んだ地点は再検索せずそのまま使う。登録スポットを
    // 指す候補は登録座標へそろえ、計算済み三脚候補データを引けるようにする。
    const location = selected
      ? snapSpotLocationToRegisteredLandmark(selected)
      : await resolveSpotLocation(query, signal);
    if (signal.aborted) throw new DOMException("検索中止", "AbortError");
    if (target === "subject") {
      void rememberUnresolvedDynamicStructure(location).catch((error) => {
        if (!isAbortError(error)) console.warn("高さ未解決Dynamic Spotを保存できませんでした", error);
      });
    }
    stopAllEditModes();
    if (target === "tripod") {
      onProgress("三脚位置の標高を取得しています…", 45);
      const pinned = viewer && !viewer.isDestroyed()
        ? await setTripodPinFromCoordinates(
            viewer,
            location.latitude,
            location.longitude,
            true
          )
        : await resolveGroundPoint(
            location.latitude,
            location.longitude,
            "三脚ピン"
          );
      if (signal.aborted) throw new DOMException("検索中止", "AbortError");
      const tripod = { ...pinned, label: location.label || "三脚ピン" };
      const center = { latitude: tripod.latitude, longitude: tripod.longitude };
      setTripodPoint(tripod);
      mapCenterRef.current = center;
      setMapCenter(center);
      if (mapDisplayMode === "3d" && viewer && !viewer.isDestroyed()) {
        flyMapToTarget(
          viewer,
          tripod.latitude,
          tripod.longitude,
          tripod.height
        );
      }
      setSpotSearchOpen(false);
      setSearchMessage(`${tripod.label}に三脚ピンを設置しました`);
      return;
    }

    // 2026-09-05追記（実機報告：進捗表示が0%のまま動かないように見えた）:
    // 三脚側は分岐直後にonProgress(45%)を出しているのに、被写体側は
    // resolveSearchSubject完了までonProgressを一切呼んでいなかった。
    // 実際には（最悪でも数秒〜今回のタイムアウト修正後は最大6秒程度）
    // 動いているだけで、進捗バーだけが更新されず「固まって見える」
    // 状態になっていた。同様に途中経過を出す。
    onProgress("被写体の標高・建物高さを確認しています…", 45);

    // 2026-09-04修正: 以前は地面確定（DEM）だけを待って即座にピンを立て、
    // 建物屋根への合わせ込みはバックグラウンドへ回して後から静かに差し替え
    // ていた（2026-09-01の速度優先の変更）。しかしこの方式では、通信が
    // 遅い・タイムアウトする等の理由でバックグラウンド更新が実質的に
    // 気づかれず、「検索すると地面にピンが立ったまま」に見える不具合が
    // 生じていた。ユーザー指摘により、建物屋根合わせ・OSM高さ推定を含めて
    // 待ってから被写体ピンを配置する方式（resolveSearchSubject、スポット
    // プリセット等と同じ経路）に戻す。
    const subjectGroundPromise = resolveGroundPoint(
      location.latitude,
      location.longitude,
      `${location.label} 地表`
    );
    const [subject, subjectGround] = await Promise.all([
      resolveSearchSubject(
        location.latitude,
        location.longitude,
        location.label,
        subjectGroundPromise,
        subjectSurfaceHintForSpotLocation(location),
        signal
      ),
      subjectGroundPromise,
    ]);
    if (signal.aborted) throw new DOMException("検索中止", "AbortError");
    const pinned = viewer && !viewer.isDestroyed()
      ? setSubjectPinFromPosition(
          viewer,
          Cartesian3.fromDegrees(
            subject.longitude,
            subject.latitude,
            subject.height
          ),
          subject.label,
          subject
        )
      : subject;
    const center = {
      latitude: pinned.latitude,
      longitude: pinned.longitude,
    };
    setSubjectPoint(pinned);
    const updatedHistory = addSubjectHistory(
      pinned,
      /^https?:\/\//i.test(query.trim()) ? "google-maps-url" : "place"
    );
    setSubjectHistory(updatedHistory);
    mapCenterRef.current = center;
    setMapCenter(center);
    if (mapDisplayMode === "3d" && viewer && !viewer.isDestroyed()) {
      flyMapToTarget(
        viewer,
        pinned.latitude,
        pinned.longitude,
        pinned.height
      );
    }
    setSpotSearchOpen(false);
    setSearchMessage(subjectPlacedMessage(pinned));
    void ensureDynamicSpot(location, pinned, subjectGround).catch((error) => {
      if (!isAbortError(error)) console.warn("Dynamic Spotのバックグラウンド登録を開始できませんでした", error);
    });
    const searchedRecord = updatedHistory[0];
    if (searchedRecord && location.locationSource === "static") {
      offerBearingProfileDownload(searchedRecord);
    }
  }

  async function applyStoredSubject(record: SubjectRecord) {
    const viewer = mapViewerRef.current;
    if (!viewer || viewer.isDestroyed()) return;
    try {
      // 修正前の履歴には屋上/地表の種別が無い。特に既知の建物・塔でDEM
      // 高度が保存されている場合、その値を再表示せず現在の屋上解決経路を
      // 通す。一度新形式で確定した履歴はそのまま再利用できる。
      // 2026-09-29: 住所検索由来の古い履歴（例:「東京スカイツリー, 2, 押上一丁目…」）は
      // 登録座標から少しずれており、計算済み三脚候補データを引けなかった。
      // 名称一致かつ近傍の登録スポットなら登録座標へ揃えて再解決する。
      // ダウンロード済みデータ（saved）は保存時の座標がキーなので動かさない。
      const snappedLocation = record.searchType === "saved"
        ? record
        : snapSpotLocationToRegisteredLandmark(record);
      const snappedToRegisteredLandmark = snappedLocation !== record;
      const surfaceHint = subjectSurfaceHintForSpotLocation(snappedLocation);
      const mustRevalidate = snappedToRegisteredLandmark ||
        record.subjectSurfaceTarget === undefined ||
        (surfaceHint.requireStructureRoof && record.subjectSurfaceTarget !== "structure-roof");
      const resolvedRecord = mustRevalidate
        ? await resolveSearchSubject(
            snappedLocation.latitude,
            snappedLocation.longitude,
            snappedLocation.label,
            undefined,
            surfaceHint
          )
        : record;
      if (viewer.isDestroyed()) return;
      stopAllEditModes();
      const pinned = setSubjectPinFromPosition(
        viewer,
        Cartesian3.fromDegrees(resolvedRecord.longitude, resolvedRecord.latitude, resolvedRecord.height),
        resolvedRecord.label,
        resolvedRecord
      );
      const center = { latitude: pinned.latitude, longitude: pinned.longitude };
      setSubjectPoint(pinned);
      setSubjectHistory(addSubjectHistory(pinned, record.searchType));
      mapCenterRef.current = center;
      setMapCenter(center);
      if (mapDisplayMode === "3d") {
        flyMapToTarget(
          viewer,
          pinned.latitude,
          pinned.longitude,
          pinned.height
        );
      }
      setSpotSearchOpen(false);
      setSearchMessage(subjectPlacedMessage(pinned));
    } catch (error) {
      console.warn("検索履歴の被写体高度を再確認できませんでした", error);
      setSearchMessage(toUserFacingErrorMessage(error, "spot-search"));
    }
  }

  async function applyDownloadedSpotData(record: DownloadedSpotDataRecord): Promise<void> {
    setSearchMessage(`${record.label || "保存済みスポット"}の高度を確認しています…`);
    try {
      // DownloadedSpotDataRecordはキャッシュ管理用の緯度経度だけを保存する。
      // 被写体として再配置する際は0mを補わず、現在の正式な高度解決経路を通す。
      const point = await resolveSearchSubject(
        record.latitude,
        record.longitude,
        record.label || "保存済みスポット",
        undefined,
        subjectSurfaceHintForSpotLocation({
          latitude: record.latitude,
          longitude: record.longitude,
          label: record.label || "保存済みスポット",
          subjectSurfaceTarget: record.subjectSurfaceTarget,
          structureHeightMeters: record.structureHeightMeters,
        })
      );
      await applyStoredSubject({
        ...point,
        id: record.subjectId,
        label: record.label || point.label,
        searchType: "saved",
        createdAt: record.downloadedAtIso,
        lastUsedAt: new Date().toISOString(),
      });
    } catch (error) {
      console.warn("ダウンロード済みスポットの高度を解決できませんでした", error);
      setSearchMessage(toUserFacingErrorMessage(error, "spot-search"));
    }
  }

  function toggleCurrentSubjectSaved() {
    if (!subjectPoint) return;
    const subjectId = idFor(subjectPoint);
    const isSaved = downloadedSpotData.some((item) => item.subjectId === subjectId);
    if (isSaved) {
      // 保存済みの場合は「保存を解除」＝端末上のダウンロード済みデータを削除する。
      void handleDeleteBearingProfileData(subjectId);
      return;
    }
    const now = new Date().toISOString();
    offerBearingProfileDownload({
      ...subjectPoint,
      id: subjectId,
      searchType: "saved",
      createdAt: now,
      lastUsedAt: now,
    });
  }

  function offerBearingProfileDownload(record: SubjectRecord) {
    if (bearingProfileAbortRef.current) {
      setSearchMessage("実行中の保存処理が終了するまでお待ちください。");
      return;
    }
    bearingProfilePendingRef.current = { record, subjectPoint: record };
    setBearingProfileDialog({
      subjectLabel: record.label || "この地点",
      progress: null,
    });
  }

  function declineBearingProfileDownload() {
    bearingProfilePendingRef.current = null;
    setBearingProfileDialog(null);
  }

  /** お気に入りは残したまま（または既に外した後でも）、三脚候補データの事前計算だけを端末から削除する。 */
  async function handleDeleteBearingProfileData(subjectId: string): Promise<void> {
    await disableBearingProfile(subjectId);
    const deletedDem = await deleteGsiDeviceTilesForDownloadedSpot(subjectId);
    const deletedSiteContext = await deletePersistentSiteContextsForSpot(subjectId);
    setDownloadedSpotData(removeDownloadedSpotData(subjectId));
    if (deletedDem.deletedTiles > 0 || deletedDem.retainedSharedTiles > 0) {
      const freedMb = deletedDem.deletedBytes / (1024 * 1024);
      setSearchMessage(`保存データを削除しました（DEM ${deletedDem.deletedTiles}枚削除 / 共有${deletedDem.retainedSharedTiles}枚保持 / OSM・水面${deletedSiteContext.deleted}件削除 / 約${freedMb.toFixed(freedMb >= 10 ? 0 : 1)}MB解放）`);
    }
  }

  async function handleDeleteDownloadedSpotDataBulk(records: DownloadedSpotDataRecord[]): Promise<void> {
    let totalDeletedTiles = 0;
    let totalRetainedSharedTiles = 0;
    let totalDeletedBytes = 0;
    let totalDeletedSiteContexts = 0;
    for (const record of records) {
      await disableBearingProfile(record.subjectId);
      const deletedDem = await deleteGsiDeviceTilesForDownloadedSpot(record.subjectId);
      const deletedSiteContext = await deletePersistentSiteContextsForSpot(record.subjectId);
      totalDeletedTiles += deletedDem.deletedTiles;
      totalRetainedSharedTiles += deletedDem.retainedSharedTiles;
      totalDeletedBytes += deletedDem.deletedBytes;
      totalDeletedSiteContexts += deletedSiteContext.deleted;
    }
    let next = listDownloadedSpotData();
    for (const record of records) next = removeDownloadedSpotData(record.subjectId);
    setDownloadedSpotData(next);
    const freedMb = totalDeletedBytes / (1024 * 1024);
    setSearchMessage(`${records.length}スポットの保存データを削除しました（DEM ${totalDeletedTiles}枚削除 / 共有${totalRetainedSharedTiles}枚保持 / OSM・水面${totalDeletedSiteContexts}件削除 / 約${freedMb.toFixed(freedMb >= 10 ? 0 : 1)}MB解放）`);
  }

  async function refreshDownloadedSpotData(record: DownloadedSpotDataRecord): Promise<void> {
    if (bearingProfileAbortRef.current) {
      setSearchMessage("実行中の保存処理が終了するまでお待ちください。");
      return;
    }
    setSearchMessage(`${record.label || "この地点"}の標高を確認しています…`);
    try {
      // 更新時も被写体の正式な屋上解決を通す。旧実装はDEM地表点へ戻して
      // 方位データを更新していたため、画面上の屋上ピンと保存データの被写体高が
      // 食い違っていた。
      const point = await resolveSearchSubject(
        record.latitude,
        record.longitude,
        record.label || "保存済みスポット",
        undefined,
        subjectSurfaceHintForSpotLocation({
          latitude: record.latitude,
          longitude: record.longitude,
          label: record.label || "保存済みスポット",
          subjectSurfaceTarget: record.subjectSurfaceTarget,
          structureHeightMeters: record.structureHeightMeters,
        })
      );
      const subjectRecord: SubjectRecord = {
        ...point,
        id: record.subjectId,
        label: record.label || point.label,
        searchType: "saved",
        createdAt: record.downloadedAtIso,
        lastUsedAt: new Date().toISOString(),
      };
      if (bearingProfileAbortRef.current) return;
      // 2026-09-30: 「一部不足」の更新は保存済み方位を捨てず、不足分（未保存方位・
      // 水面・周辺情報）だけを取得する。保存完了済みの明示的な更新だけ全再取得する。
      bearingProfilePendingRef.current = { record: subjectRecord, subjectPoint: point, forceRefresh: record.status === "complete" };
      setBearingProfileDialog({
        subjectLabel: record.label || "この地点",
        progress: null,
      });
    } catch (error) {
      console.warn("ダウンロード済みスポットの更新用標高を解決できませんでした", error);
      setSearchMessage(toUserFacingErrorMessage(error, "spot-search"));
    }
  }

  async function confirmBearingProfileDownload() {
    if (bearingProfileAbortRef.current) return;
    const pending = bearingProfilePendingRef.current;
    if (!pending) {
      setBearingProfileDialog(null);
      return;
    }
    const { record, subjectPoint: downloadPoint, forceRefresh = false, allowSlowDirectDownload = false } = pending;
    const controller = new AbortController();
    bearingProfileAbortRef.current = controller;
    setBearingProfileDialog({
      subjectLabel: record.label || "この地点",
      progress: { totalSteps: 0, completedSteps: 0, currentBearingDegrees: null, phase: "preparing" },
    });
    // Preflight storage guard. Estimate from already-managed spots when available;
    // otherwise use a conservative 32 MiB planning estimate. The registered Fuji
    // 100 km profile has about ten times the points of the normal 10 km profile,
    // so reserve 192 MiB before starting it. This is only a guard;
    // actual IndexedDB write failures are also detected below.
    try {
      const estimate = await withAbortableTimeout(async () => navigator.storage?.estimate?.(),
        3_000, "保存容量の確認がタイムアウトしました", controller.signal);
      if (bearingProfileAbortRef.current !== controller) return;
      if (typeof estimate?.quota === "number" && typeof estimate?.usage === "number") {
        const remaining = Math.max(0, estimate.quota - estimate.usage);
        const managedCount = Math.max(1, downloadedSpotData.length);
        const observedAverage = downloadedSpotStorageSummary && downloadedSpotData.length > 0
          ? downloadedSpotStorageSummary.uniqueManagedBytes / managedCount
          : 0;
        const plannedMaxDistanceMeters = registeredProfileCoverageDistanceMeters(
          downloadPoint.latitude,
          downloadPoint.longitude,
          precisionSettings.tripodSearchMaxDistanceMeters
        );
        const minimumPlanningBytes = plannedMaxDistanceMeters >= 100_000
          ? 192 * 1024 * 1024
          : 32 * 1024 * 1024;
        const estimatedRequired = Math.max(minimumPlanningBytes, Math.ceil(observedAverage * 1.25));
        if (remaining < estimatedRequired) {
          setSearchMessage(`端末の保存空き容量が不足しています（推定必要容量 約${Math.ceil(estimatedRequired / 1048576)}MB / 利用可能 約${Math.floor(remaining / 1048576)}MB）。ダウンロードを開始しませんでした。`);
          setBearingProfileDialog(null);
          bearingProfilePendingRef.current = null;
          bearingProfileAbortRef.current = null;
          return;
        }
      }
    } catch {
      // StorageManager unavailable: continue and rely on write-failure detection.
    }
    if (bearingProfileAbortRef.current !== controller || controller.signal.aborted) {
      if (bearingProfileAbortRef.current === controller) {
        bearingProfileAbortRef.current = null;
        bearingProfilePendingRef.current = null;
        setBearingProfileDialog(null);
      }
      return;
    }
    try {
      // Refresh can replace part of the saved profiles before it fails or is
      // cancelled. Keep an older completion flag from masking that partial run.
      if (forceRefresh) {
        const previous = listDownloadedSpotData().find((item) => item.subjectId === record.id);
        if (previous) setDownloadedSpotData(upsertDownloadedSpotData({ ...previous, status: "partial" }));
      }
      const requestedMaxDistanceMeters = registeredProfileCoverageDistanceMeters(
        downloadPoint.latitude,
        downloadPoint.longitude,
        precisionSettings.tripodSearchMaxDistanceMeters
      );
      const runBackfill = (options: {
        maxDistanceMeters: number;
        forceRefresh: boolean;
        allowDirectFallback?: boolean;
      }) => backfillBearingProfiles({
        subjectId: record.id,
        subjectPoint: downloadPoint,
        cameraSettings,
        maxDistanceMeters: options.maxDistanceMeters,
        signal: controller.signal,
        forceRefresh: options.forceRefresh,
        allowDirectFallback: options.allowDirectFallback,
        onProgress: (progress) => {
          if (bearingProfileAbortRef.current !== controller || controller.signal.aborted) return;
          setBearingProfileDialog({
            subjectLabel: record.label || "この地点",
            progress,
          });
        },
      });
      // 2026-10-09修正: 内蔵スポットの計算済みデータは決まった範囲（10km、富士山のみ100km）で
      // 作ってある。探索距離の設定がそれより大きいと、以前は計算済みデータを一切使わず、
      // PC側（Eドライブ）で計算できなければ1方位ずつの直接取得（約1時間以上）へ進んでいた。
      // 設定距離ぶんをサーバーから得られない場合は、まず計算済みデータ（配信済みの範囲）を
      // 保存する。設定距離まで直接取得するかどうかは、その後で利用者が選ぶ。
      const precomputedTarget = findPrecomputedBearingProfileTarget(
        downloadPoint.latitude,
        downloadPoint.longitude
      );
      const precomputedRangeMeters = precomputedTarget &&
        requestedMaxDistanceMeters > precomputedTarget.maxDistanceMeters + 0.01
        ? precomputedTarget.maxDistanceMeters
        : null;
      let savedRangeLimitedToMeters: number | null = null;
      let backfillResult: Awaited<ReturnType<typeof backfillBearingProfiles>>;
      if (precomputedRangeMeters !== null && !allowSlowDirectDownload) {
        backfillResult = await runBackfill({
          maxDistanceMeters: requestedMaxDistanceMeters,
          forceRefresh,
          allowDirectFallback: false,
        });
        if (
          !controller.signal.aborted && !backfillResult.aborted &&
          backfillResult.storageWriteFailures === 0 && backfillResult.failedBearings > 0
        ) {
          // 上の試行で設定距離ぶんを保存できた方位は、そのまま残す（forceRefreshしない）。
          const withinPrecomputedRange = await runBackfill({
            maxDistanceMeters: precomputedRangeMeters,
            forceRefresh: false,
            allowDirectFallback: false,
          });
          const savedAllBearings = withinPrecomputedRange.failedBearings === 0 &&
            withinPrecomputedRange.successfulBearings === withinPrecomputedRange.requestedBearings;
          if (withinPrecomputedRange.aborted || withinPrecomputedRange.storageWriteFailures > 0 || savedAllBearings) {
            backfillResult = withinPrecomputedRange;
            if (savedAllBearings) savedRangeLimitedToMeters = precomputedRangeMeters;
          } else {
            // 計算済みデータも得られない場合は、従来どおり直接取得で設定距離ぶんを集める。
            backfillResult = await runBackfill({ maxDistanceMeters: requestedMaxDistanceMeters, forceRefresh: false });
          }
        }
      } else {
        backfillResult = await runBackfill({ maxDistanceMeters: requestedMaxDistanceMeters, forceRefresh });
      }
      if (bearingProfileAbortRef.current === controller && !controller.signal.aborted) {
        if (backfillResult.storageWriteFailures > 0) {
          setSearchMessage(`${record.label || "この地点"}の保存中に端末ストレージへの書き込みが${backfillResult.storageWriteFailures}件失敗しました。保存完了にはしていません。空き容量を確認して再実行してください。`);
          return;
        }
        if (backfillResult.aborted) {
          setSearchMessage(`${record.label || "この地点"}のダウンロードは中止されました。保存完了にはしていません。`);
          return;
        }
        if (backfillResult.requestedBearings > 0 && backfillResult.successfulBearings !== backfillResult.requestedBearings) {
          setSearchMessage(`${record.label || "この地点"}の高精度データが一部取得できませんでした（成功 ${backfillResult.successfulBearings} / ${backfillResult.requestedBearings}方位、失敗 ${backfillResult.failedBearings}方位）。保存完了にはしていません。再実行してください。`);
          return;
        }
        if (backfillResult.demTileFailures > 0) {
          // 2026-09-30: 三脚候補に必要なのは方位プロファイルであり、それは全方位
          // そろっている（上の判定を通過済み）。保存用DEMタイルの欠けで保存済み
          // プロファイルまで使わない状態にしない。欠けたタイルは探索時にも
          // R2 → Eドライブ → 国土地理院の順で取得され端末へ保存される。
          enableBearingProfile(record.id, record.label || "この地点");
          setDownloadedSpotData(upsertDownloadedSpotData({
            subjectId: record.id, label: record.label || "この地点",
            latitude: downloadPoint.latitude, longitude: downloadPoint.longitude,
            downloadedAtIso: new Date().toISOString(), status: "partial",
            profilePoints: backfillResult.profilePoints, highPrecisionPoints: backfillResult.highPrecisionPoints,
            demTileCount: backfillResult.demTileCount, demTileBytes: backfillResult.demTileBytes,
            subjectSurfaceTarget: downloadPoint.subjectSurfaceTarget,
            structureHeightMeters: downloadPoint.structureHeightMeters,
          }));
          setSearchMessage(
            `${record.label || "この地点"}の地形プロファイルを保存し、三脚候補の計算に使用します。` +
            `ただし保存用DEMタイル${backfillResult.demTileFailures}枚を取得できませんでした。` +
            "不足分は探索時にも取得されます。「更新」で事前に再取得することもできます。"
          );
          return;
        }
        enableBearingProfile(record.id, record.label || "この地点");
        setDownloadedSpotData(upsertDownloadedSpotData({
          subjectId: record.id,
          label: record.label || "この地点",
          latitude: downloadPoint.latitude,
          longitude: downloadPoint.longitude,
          downloadedAtIso: new Date().toISOString(),
          status: "complete",
          profilePoints: backfillResult.profilePoints,
          highPrecisionPoints: backfillResult.highPrecisionPoints,
          demTileCount: backfillResult.demTileCount,
          demTileBytes: backfillResult.demTileBytes,
          subjectSurfaceTarget: downloadPoint.subjectSurfaceTarget,
          structureHeightMeters: downloadPoint.structureHeightMeters,
        }));
        if (!forceRefresh) {
          justSavedDownloadTokenRef.current += 1;
          setJustSavedDownload({ token: justSavedDownloadTokenRef.current, id: record.id });
        }
        if (savedRangeLimitedToMeters !== null) {
          const savedKm = Math.round(savedRangeLimitedToMeters / 1000);
          const settingKm = Math.round(requestedMaxDistanceMeters / 1000);
          const message =
            `${record.label || "この地点"}の計算済みデータ（${savedKm}kmまで）を保存しました。` +
            `探索距離の設定は${settingKm}kmですが、${savedKm}kmより先のデータは現在サーバーから取得できません。` +
            `${savedKm}kmより遠い三脚候補は、通常の計算で求めます。`;
          setSearchMessage(message);
          showUserNotice({
            key: `bearing-profile-range:${record.id}`,
            tone: "warning",
            message,
            actionLabel: `${settingKm}kmまで直接取得する（時間がかかります）`,
            onAction: () => {
              if (bearingProfileAbortRef.current) return;
              bearingProfilePendingRef.current = {
                record,
                subjectPoint: downloadPoint,
                allowSlowDirectDownload: true,
              };
              setBearingProfileDialog({
                subjectLabel: record.label || "この地点",
                progress: null,
              });
            },
          });
        } else {
          setSearchMessage(`${record.label || "この地点"}の高精度周辺データを保存しました`);
        }
      }
    } catch (error) {
      if (bearingProfileAbortRef.current === controller && !controller.signal.aborted && !isAbortError(error)) {
        console.warn("方位プロファイルの事前計算に失敗しました", error);
        // 2026-09-10追記: システム障害による早期中止（backfillBearingProfiles
        // 内のabortReason）は、通常のエラーとは原因が異なり再試行しても
        // 回復しない可能性が高いため、汎用メッセージで上書きせずそのまま出す。
        const message = error instanceof Error && error.message
          ? error.message
          : "三脚候補データの保存中にエラーが発生しました";
        setSearchMessage(`${record.label || "この地点"}: ${message}`);
        showUserNotice({
          key: `bearing-profile-download:${record.id}`,
          tone: "error",
          message: `${record.label || "この地点"}: ${message}`,
          actionLabel: "再試行",
          onAction: () => {
            if (bearingProfileAbortRef.current) return;
            bearingProfilePendingRef.current = {
              record,
              subjectPoint: downloadPoint,
              forceRefresh,
            };
            setBearingProfileDialog({
              subjectLabel: record.label || "この地点",
              progress: null,
            });
          },
        });
      }
    } finally {
      if (bearingProfileAbortRef.current === controller) {
        bearingProfileAbortRef.current = null;
        bearingProfilePendingRef.current = null;
        setBearingProfileDialog(null);
      }
    }
  }

  function cancelBearingProfileDownload() {
    bearingProfileAbortRef.current?.abort();
    // Keep the job guard until its cleanup has finished. A replacement job must
    // not share the same spot's capture with the cancelled job's finalization.
    setBearingProfileDialog(null);
  }

  async function applySpotPreset(result: SpotPresetResult): Promise<void> {
    const viewer = mapViewerRef.current;
    if (!viewer || viewer.isDestroyed()) {
      setSearchMessage("マップの読込完了後に構図を適用してください");
      return;
    }
    let appliedResult = result;
    if (precisionSettings.accuracyMode === "highest") {      setSpotSearchOpen(false);
      setHighestPrecisionProgress({
        percent: 2,
        message: "三脚位置をGoogleタイルモードで計算中",
      });
      try {
        const refined = await refineSpotPresetHighestPrecision(
          viewer,
          result,
          {
            ...cameraSettings,
            focalLengthMm: result.focalLengthMm,
          },
          previewAspectRatio,
          calculationMode,
          setHighestPrecisionProgress,
          previewRefractionWeather
        );
        appliedResult = {
          ...result,
          subject: refined.subject,
          tripod: refined.tripod,
        };
      } catch (error) {
        console.warn("Googleタイルモード処理を完了できませんでした", error);
        setHighestPrecisionProgress(null);
        const message = toUserFacingErrorMessage(error, "highest-precision");
        setSearchMessage(message);
        showUserNotice({
          key: "highest-precision",
          tone: "error",
          message,
          actionLabel: "検索結果へ戻る",
          onAction: () => setSpotSearchOpen(true),
        });
        return;
      }
    }
    // 旧プリセット結果だけ屋上解決を補完する。既に屋上として確定した
    // subjectへOSMの構造物高を再加算すると、屋根+建物高の二重加算になるため、
    // 新しい検索結果はそのまま使う。未解決結果は必ずDEM地面を基準にする
    // resolveSearchSubjectへ戻してから確定する。
    if (
      precisionSettings.accuracyMode !== "highest" &&
      appliedResult.subject.subjectSurfaceTarget !== "structure-roof"
    ) {
      try {
        const surfaceHint = subjectSurfaceHintForSpotLocation(appliedResult.subject);
        const resolvedSubject = await resolveSearchSubject(
          appliedResult.subject.latitude,
          appliedResult.subject.longitude,
          appliedResult.subject.label,
          undefined,
          surfaceHint
        );
        appliedResult = { ...appliedResult, subject: resolvedSubject };
      } catch (error) {
        console.warn("被写体の建物屋根への合わせ込みに失敗しました", error);
        if (subjectSurfaceHintForSpotLocation(appliedResult.subject).requireStructureRoof) {
          setSearchMessage(toUserFacingErrorMessage(error, "spot-search"));
          return;
        }
      }
    }
    stopAllEditModes();
    const subject = setSubjectPinFromPosition(
      viewer,
      Cartesian3.fromDegrees(appliedResult.subject.longitude, appliedResult.subject.latitude, appliedResult.subject.height),
      appliedResult.subject.label,
      appliedResult.subject
    );
    const tripod = setTripodPin(
      viewer,
      Cartesian3.fromDegrees(appliedResult.tripod.longitude, appliedResult.tripod.latitude, appliedResult.tripod.height),
      appliedResult.tripod
    );
    const localizedDate = zonedDateTimeLocalFromDate(appliedResult.date, appliedResult.timeZone);
    setSubjectPoint(subject);
    setTripodPoint(tripod);
    setCameraSettings((current) => ({
      ...current,
      focalLengthMm: appliedResult.focalLengthMm,
    }));
    setCelestialVisibility({
      sun: appliedResult.celestialId === "sun",
      moon: appliedResult.celestialId === "moon",
      milkyWay: appliedResult.celestialId === "milkyWay",
      polaris: false,
    });
    timeZoneRef.current = appliedResult.timeZone;
    setTimeZone(appliedResult.timeZone);
    dateTimeLocalRef.current = localizedDate;
    setDateTimeLocal(localizedDate);
    const center = { latitude: appliedResult.subject.latitude, longitude: appliedResult.subject.longitude };
    mapCenterRef.current = center;
    setMapCenter(center);
    setSpotSearchOpen(false);
    setHighestPrecisionProgress(null);
    setSearchMessage(
      precisionSettings.accuracyMode === "highest"
        ? `${appliedResult.celestialLabel}のGoogleタイルモード構図を適用しました`
        : `${appliedResult.celestialLabel}の構図を適用しました`
    );
  }

  // 旧スポット日時・構図検索の計算実装は精度監査用に温存するが、UIからは
  // 完全に切り離す。日時・天体検索は専用の通過日時検索からのみ利用する。
  void searchFromSpotScreen;
  void resumeSpotSearch;
  void applySpotPreset;

  function saveCurrentComposition(): void {
    setProjectSaveTripodOverride(null);
    if (!subjectPoint || !tripodPoint) {
      setSearchMessage("保存するには三脚ピンと被写体ピンを設定してください");
      return;
    }
    setProjectSaveOpen(true);
  }

  async function saveCurrentCompositionFromAr(): Promise<void> {
    if (!subjectPoint) {
      setSearchMessage("保存するには被写体を設定してください");
      return;
    }
    const location = arTracking.location;
    if (!location) {
      setSearchMessage("現在地を取得してから保存してください");
      return;
    }
    // GPSが高度を取得できない場合はDEM（地形データ）へフォールバックする。
    // 0mへ単純フォールバックすると、保存した撮影計画へ実際の地表と大きく
    // 異なる高度が恒久的に入ってしまうため。
    const height = location.altitudeMeters ?? (
      await resolveGroundPoint(location.latitude, location.longitude, "AR現在地")
        .then((point) => point.height)
        .catch(() => 0)
    );
    setProjectSaveTripodOverride({
      latitude: location.latitude,
      longitude: location.longitude,
      height,
      label: "AR現在地",
    });
    setProjectSaveOpen(true);
  }

  function formatProjectFallbackName(date: Date): string {
    const parts = new Intl.DateTimeFormat("ja-JP", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hour12: false,
    }).formatToParts(date);
    const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return `${value.year}-${value.month}-${value.day} ${value.hour}:${value.minute}`;
  }

  function commitProjectSave(name: string, calendarRegistered: boolean): void {
    const effectiveTripod = projectSaveTripodOverride ?? tripodPoint;
    if (!subjectPoint || !effectiveTripod) return;
    const now = new Date();
    const project: PlannerProject = {
      id: crypto.randomUUID?.() ?? `project-${now.getTime()}`,
      name: name || formatProjectFallbackName(now),
      createdAtIso: now.toISOString(), updatedAtIso: now.toISOString(),
      shootingDateTimeLocal: dateTimeLocal, timeZone, calendarRegistered,
      subject: subjectPoint, tripod: effectiveTripod, foregroundObjects,
      cameraSettings, celestialVisibility, previewFrameMode, mapViewMode: "2d", mapZoom, mapCenter,
      displaySettings: { celestialMenuOpen },
    };
    setProjects(upsertProject(project));
    setActivePlannerProjectId(project.id);
    const snapshot = terrainArcSnapshot;
    setLoadedProjectTerrainArc({ projectId: project.id, snapshot });
    if (snapshot) {
      void saveProjectTerrainArcSnapshot(project.id, snapshot).catch((error: unknown) => {
        console.warn("プリセットの確定三脚候補線を保存できませんでした", error);
      });
    }
    setProjectSaveOpen(false);
    setProjectSaveTripodOverride(null);
    setSearchMessage("現在の撮影計画をプロジェクトへ保存しました");
  }

  async function loadPlannerProject(project: PlannerProject): Promise<void> {
    const viewer = mapViewerRef.current;
    if (!viewer || viewer.isDestroyed()) { setSearchMessage("マップの読込完了後にプロジェクトを読み込んでください"); return; }
    // ピンを切り替えてから読み始めると、復元前に同じ小数方位の
    // Eドライブ要求が走る。高さ補正と並行して先に端末キャッシを読む。
    const terrainArcSnapshotPromise = loadProjectTerrainArcSnapshot(project.id)
      .catch((error: unknown) => {
        console.warn("プリセットの確定三脚候補線を読み込めませんでした", error);
        return null;
      });
    let projectSubject = project.subject;
    const storedSurfaceHint = subjectSurfaceHintForSpotLocation(project.subject);
    if (
      project.subject.subjectSurfaceTarget === undefined ||
      (storedSurfaceHint.requireStructureRoof && project.subject.subjectSurfaceTarget !== "structure-roof")
    ) {
      setSearchMessage(`プロジェクト「${project.name}」の被写体高度を確認しています…`);
      try {
        projectSubject = await resolveSearchSubject(
          project.subject.latitude,
          project.subject.longitude,
          project.subject.label,
          undefined,
          storedSurfaceHint
        );
      } catch (error) {
        console.warn("保存済みプロジェクトの被写体高度を再確認できませんでした", error);
        setSearchMessage(toUserFacingErrorMessage(error, "spot-search"));
        return;
      }
      if (viewer.isDestroyed()) return;
      // 一度補正した旧形式プロジェクトは次回から同じ正式高度を利用する。
      if (projectSubject.subjectSurfaceTarget !== project.subject.subjectSurfaceTarget ||
        projectSubject.height !== project.subject.height) {
        setProjects(upsertProject({
          ...project,
          subject: projectSubject,
          updatedAtIso: new Date().toISOString(),
        }));
      }
    }
    const terrainArcSnapshot = await terrainArcSnapshotPromise;
    if (viewer.isDestroyed()) return;
    setActivePlannerProjectId(project.id);
    setLoadedProjectTerrainArc({ projectId: project.id, snapshot: terrainArcSnapshot });
    stopAllEditModes();
    const subject = setSubjectPinFromPosition(viewer, Cartesian3.fromDegrees(projectSubject.longitude, projectSubject.latitude, projectSubject.height), projectSubject.label, projectSubject);
    const tripod = setTripodPin(viewer, Cartesian3.fromDegrees(project.tripod.longitude, project.tripod.latitude, project.tripod.height), project.tripod);
    setSubjectPoint(subject); setTripodPoint(tripod);

    // 2026-08-26追記: プロジェクトを開いた直後の最初の三脚探索が、
    // 距離ヒントなしの全距離走査（8m〜50km）になり、無駄に多くの地形
    // データ取得（実機で205点）が発生していた不具合の修正。
    // 「プロジェクトから呼んでいるので初めてではない」にもかかわらず、
    // tripodHintSubjectRef／tripodCandidatesRef はページ読込のたびに
    // 空の状態から始まるため、ヒントが一切効いていなかった。
    // 保存済みの被写体〜三脚間の距離を使い、プロジェクト保存時点で
    // 有効だった天体それぞれに対する初期ヒントとして復元する。
    const savedDistanceMeters = calculateKarneyLineMetrics(tripod, subject).distanceMeters;
    const enabledCelestialIds = (Object.keys(project.celestialVisibility) as CelestialBodyId[])
      .filter((id) => project.celestialVisibility[id]);
    tripodCandidatesRef.current = enabledCelestialIds.map((id) => ({
      id,
      label: "",
      latitude: tripod.latitude,
      longitude: tripod.longitude,
      height: tripod.height,
      distanceMeters: savedDistanceMeters,
      solutionType: "aligned",
    }));
    tripodHintSubjectRef.current = { latitude: subject.latitude, longitude: subject.longitude };

    // 旧形式（ジオイド高・標高フィールド未保存）のプロジェクトは、標高が
    // 楕円体高のまま扱われ、日本国内で約30〜40mの系統誤差になりうる。
    // 楕円体高（3D位置）自体は保存済みの値のまま変更せず、ジオイド高だけを
    // 取得し直して標高を補正する。
    const geoidBackfillRequestId = ++geoidBackfillRequestRef.current;
    if (!isResolvedGroundPoint(subject)) {
      void resolveGroundPointFrom3dSurface(
        Cartesian3.fromDegrees(subject.longitude, subject.latitude, subject.height),
        subject.label
      ).then((resolved) => {
        if (geoidBackfillRequestId !== geoidBackfillRequestRef.current) return;
        setSubjectPoint((current) =>
          current && current.latitude === subject.latitude && current.longitude === subject.longitude
            ? resolved
            : current
        );
      }).catch((error: unknown) => {
        console.warn("旧形式プロジェクトの被写体標高を補正できませんでした", error);
      });
    }
    if (!isResolvedGroundPoint(tripod)) {
      void resolveGroundPointFrom3dSurface(
        Cartesian3.fromDegrees(tripod.longitude, tripod.latitude, tripod.height),
        tripod.label
      ).then((resolved) => {
        if (geoidBackfillRequestId !== geoidBackfillRequestRef.current) return;
        setTripodPoint((current) =>
          current && current.latitude === tripod.latitude && current.longitude === tripod.longitude
            ? resolved
            : current
        );
      }).catch((error: unknown) => {
        console.warn("旧形式プロジェクトの三脚標高を補正できませんでした", error);
      });
    }
    const loadedForegroundObjects = (project.foregroundObjects ?? []).map((object) => ({
      ...object,
      type: "person" as const,
      heightCm: normalizeForegroundHeightCm(object.heightCm),
    }));
    setForegroundObjects(loadedForegroundObjects);
    const loadedForeground = loadedForegroundObjects[0];
    if (loadedForeground) {
      plannedForegroundHeightCmRef.current = loadedForeground.heightCm;
      setPlannedForegroundHeightCm(loadedForeground.heightCm);
    }
    if (loadedForeground?.enabled && !Number.isFinite(loadedForeground.groundHeightMeters)) {
      const requestId = ++foregroundTerrainRequestRef.current;
      void resolveGroundPoint(
        loadedForeground.latitude,
        loadedForeground.longitude,
        "前景・中景オブジェクト"
      ).then((point) => {
        if (requestId !== foregroundTerrainRequestRef.current) return;
        setForegroundObjects((current) => current.map((object, index) =>
          index === 0 ? { ...object, groundHeightMeters: point.ellipsoidalHeightMeters } : object
        ));
      }).catch((error: unknown) => {
        console.warn("保存済み前景オブジェクト地点の標高を取得できませんでした", error);
      });
    }
    setCameraSettings(project.cameraSettings);
    setCelestialVisibility(normalizeCelestialVisibility(project.celestialVisibility)); setPreviewFrameMode(project.previewFrameMode);
    setMapZoom(project.mapZoom); setMapCenter(project.mapCenter); mapCenterRef.current = project.mapCenter;
    setCelestialMenuOpen(project.displaySettings.celestialMenuOpen);
    timeZoneRef.current = project.timeZone; setTimeZone(project.timeZone);
    dateTimeLocalRef.current = project.shootingDateTimeLocal; setDateTimeLocal(project.shootingDateTimeLocal);
    setSavedPlansOpen(false); setCalendarOpen(false);
    setSearchMessage(`プロジェクト「${project.name}」を読み込みました`);
  }

  function updatePlannerProject(project: PlannerProject): void { setProjects(upsertProject(project)); }
  function removePlannerProject(id: string): void {
    setProjects(deleteProject(id));
    void deleteProjectTerrainArcSnapshot(id).catch((error: unknown) => {
      console.warn("プリセットの確定三脚候補線を削除できませんでした", error);
    });
    if (activePlannerProjectId === id) {
      setActivePlannerProjectId(null);
      setLoadedProjectTerrainArc(null);
    }
  }

  async function shareUrlViaSystemOrClipboard(url: string): Promise<void> {
    const nav = navigator as Navigator & { share?: (data: { title?: string; url?: string }) => Promise<void> };
    if (nav.share) {
      try {
        await nav.share({ title: "AstroSight 撮影計画", url });
        return;
      } catch (error) {
        if ((error as { name?: string } | null)?.name === "AbortError") return;
        // 共有シートが使えない場合はクリップボードへフォールバックする。
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setSearchMessage("共有リンクをコピーしました。相手に送ってください");
    } catch (error) {
      console.warn("共有リンクのクリップボードコピーに失敗しました", error);
      setSearchMessage(`共有リンクを作成しました（コピーは失敗）：${url}`);
    }
  }

  function shareProject(project: PlannerProject): void {
    // 緯度経度・カメラ設定・表示設定だけを載せる。高度は受信側で必ず取り直すため含めない。
    const code = encodeProjectShareCode({
      name: project.name,
      shootingDateTimeLocal: project.shootingDateTimeLocal,
      timeZone: project.timeZone,
      subject: {
        latitude: project.subject.latitude,
        longitude: project.subject.longitude,
        label: project.subject.label,
        subjectSurfaceTarget: project.subject.subjectSurfaceTarget,
        structureHeightMeters: project.subject.structureHeightMeters,
      },
      tripod: {
        latitude: project.tripod.latitude,
        longitude: project.tripod.longitude,
        label: project.tripod.label,
      },
      foregroundObjects: (project.foregroundObjects ?? []).map((object) => ({
        type: object.type,
        latitude: object.latitude,
        longitude: object.longitude,
        heightCm: object.heightCm,
        enabled: object.enabled,
      })),
      cameraSettings: project.cameraSettings,
      celestialVisibility: project.celestialVisibility,
      previewFrameMode: project.previewFrameMode,
    });
    const url = `${window.location.origin}${window.location.pathname}#share=${code}`;
    setQrShareProjectName(project.name);
    setQrShareUrl(url);
  }

  function closeQrShareDialog(): void {
    setQrShareUrl(null);
    setQrShareProjectName("");
  }

  function handleQrScanned(text: string): void {
    setQrScanOpen(false);
    importShareLinkOrCode(text);
  }

  function cancelSharedImport(): void {
    setSharedImportPayload(null);
    setSharedImportError(null);
    setSharedImportBusy(false);
    if (window.location.hash.startsWith("#share=")) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }

  async function confirmSharedImport(): Promise<void> {
    if (!sharedImportPayload) return;
    const viewer = mapViewerRef.current;
    if (!viewer || viewer.isDestroyed()) {
      setSharedImportError("マップの読込完了後に取り込んでください");
      return;
    }
    setSharedImportBusy(true);
    setSharedImportError(null);
    try {
      // 高度はこの端末のHeightResolverで必ず取り直す。送信側の値は使わない。
      // どれか1つでも失敗したら全体を中止する（部分的な取り込みはしない）。
      const [subject, tripod, resolvedForegroundHeights] = await Promise.all([
        resolveSearchSubject(
          sharedImportPayload.subject.latitude,
          sharedImportPayload.subject.longitude,
          sharedImportPayload.subject.label,
          undefined,
          subjectSurfaceHintForSpotLocation(sharedImportPayload.subject)
        ),
        resolveGroundPoint(
          sharedImportPayload.tripod.latitude,
          sharedImportPayload.tripod.longitude,
          sharedImportPayload.tripod.label
        ),
        Promise.all(
          sharedImportPayload.foregroundObjects.map((object) =>
            resolveGroundPoint(object.latitude, object.longitude, "人物・前景オブジェクト")
          )
        ),
      ]);

      stopAllEditModes();
      const subjectPin = setSubjectPinFromPosition(
        viewer,
        Cartesian3.fromDegrees(subject.longitude, subject.latitude, subject.height),
        subject.label,
        subject
      );
      const tripodPin = setTripodPin(
        viewer,
        Cartesian3.fromDegrees(tripod.longitude, tripod.latitude, tripod.height),
        tripod
      );
      setSubjectPoint(subjectPin);
      setTripodPoint(tripodPin);
      setForegroundObjects(
        sharedImportPayload.foregroundObjects.map((object, index) => ({
          id: crypto.randomUUID?.() ?? `foreground-${Date.now()}-${index}`,
          type: object.type,
          latitude: object.latitude,
          longitude: object.longitude,
          heightCm: normalizeForegroundHeightCm(object.heightCm),
          enabled: object.enabled,
          groundHeightMeters: resolvedForegroundHeights[index]?.ellipsoidalHeightMeters,
        }))
      );
      setCameraSettings(sharedImportPayload.cameraSettings);
      setCelestialVisibility(normalizeCelestialVisibility(sharedImportPayload.celestialVisibility));
      setPreviewFrameMode(sharedImportPayload.previewFrameMode);
      timeZoneRef.current = sharedImportPayload.timeZone;
      setTimeZone(sharedImportPayload.timeZone);
      dateTimeLocalRef.current = sharedImportPayload.shootingDateTimeLocal;
      setDateTimeLocal(sharedImportPayload.shootingDateTimeLocal);
      setMapCenter({ latitude: subject.latitude, longitude: subject.longitude });

      // 取り込んだら自動的にプリセット（プロジェクト）としても保存する。
      const now = new Date();
      const importedProject: PlannerProject = {
        id: crypto.randomUUID?.() ?? `project-${now.getTime()}`,
        name: sharedImportPayload.name || formatProjectFallbackName(now),
        createdAtIso: now.toISOString(),
        updatedAtIso: now.toISOString(),
        shootingDateTimeLocal: sharedImportPayload.shootingDateTimeLocal,
        timeZone: sharedImportPayload.timeZone,
        calendarRegistered: false,
        subject: subjectPin,
        tripod: tripodPin,
        foregroundObjects: sharedImportPayload.foregroundObjects.map((object, index) => ({
          id: crypto.randomUUID?.() ?? `foreground-${now.getTime()}-${index}`,
          type: object.type,
          latitude: object.latitude,
          longitude: object.longitude,
          heightCm: normalizeForegroundHeightCm(object.heightCm),
          enabled: object.enabled,
          groundHeightMeters: resolvedForegroundHeights[index]?.ellipsoidalHeightMeters,
        })),
        cameraSettings: sharedImportPayload.cameraSettings,
        celestialVisibility: sharedImportPayload.celestialVisibility,
        previewFrameMode: sharedImportPayload.previewFrameMode,
        mapViewMode: "2d", mapZoom, mapCenter,
        displaySettings: { celestialMenuOpen },
      };
      setProjects(upsertProject(importedProject));

      setSharedImportPayload(null);
      setSharedImportBusy(false);
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      setSearchMessage("共有された撮影計画を取り込み、プリセットに保存しました（高度はこの端末で取得し直しました）");
    } catch (error) {
      console.warn("共有された撮影計画の高度を取得できませんでした", error);
      setSharedImportBusy(false);
      setSharedImportError(
        "高度（標高）を取得できなかったため取り込めませんでした。通信状態を確認して再試行してください"
      );
    }
  }

  /** 共有コードを検証しながら開き、取り込み確認ダイアログを表示する。 */
  function openSharedImportFromCode(code: string): void {
    try {
      setSharedImportPayload(decodeProjectShareCode(code));
      setSharedImportError(null);
    } catch (error) {
      const message = error instanceof ProjectShareCodeError
        ? error.message
        : "共有リンクを読み取れませんでした";
      setSearchMessage(message);
    }
  }

  /** プリセットメニューの「取り込む」欄向け。URL全体・コード単体どちらの貼り付けにも対応する。 */
  function importShareLinkOrCode(text: string): void {
    const trimmed = text.trim();
    if (!trimmed) return;
    const hashIndex = trimmed.indexOf("#share=");
    const code = hashIndex >= 0 ? trimmed.slice(hashIndex + "#share=".length) : trimmed;
    openSharedImportFromCode(code);
  }

  useEffect(() => {
    const hash = window.location.hash;
    if (!hash.startsWith("#share=")) return;
    openSharedImportFromCode(hash.slice("#share=".length));
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function toggleSubjectPlacement() {
    if (placementModeRef.current === "subject") {
      stopPlacementMode();
      setSearchMessage("被写体ピン変更を終了しました");
      return;
    }

    stopAllEditModes();
    setMapTool("none");
    setSpotSearchOpen(false);

    placementModeRef.current = "subject";
    setSubjectPlacementActive(true);
    setSearchMessage(mapDisplayMode === "3d" ? "3Dマップ上で被写体を置く表面をタップしてください" : "2D地図上で被写体の周辺位置をクリックしてください。正式な3D位置は上側プレビューで指定できます");
  }

  type ForegroundPlacementSource = "subject-pin" | "map-2d" | "map-2d-resolved" | "map-3d-surface";

  function placeForegroundAtCoordinates(
    latitude: number,
    longitude: number,
    preferredGroundHeightMeters?: number,
    allowSubjectEndpoint = false,
    preferredHeightCm?: number,
    source: ForegroundPlacementSource = "map-2d"
  ): boolean {
    if (!tripodPoint || !subjectPoint) {
      setSearchMessage("三脚ピンと被写体ピンを先に配置してください");
      return false;
    }

    // 人物位置はユーザーが選択した座標をそのまま保持する。
    // 旧実装の「三脚－被写体間の回廊」制限は、2D地図の投影誤差や
    // スマートフォンのタップ誤差で正しい地点を拒否するため廃止する。
    const constrained = { latitude, longitude };
    void allowSubjectEndpoint;

    const fullDistance = calculateKarneyLineMetrics(tripodPoint, subjectPoint).distanceMeters;
    const placementPoint = {
      latitude: constrained.latitude,
      longitude: constrained.longitude,
      height: tripodPoint.height,
      label: "人物配置地点",
    };
    const distanceFromTripod = calculateKarneyLineMetrics(tripodPoint, placementPoint).distanceMeters;
    const ratio = fullDistance > 0
      ? Math.max(0, Math.min(1, distanceFromTripod / fullDistance))
      : 0;
    const interpolatedHeight = tripodPoint.height +
      (subjectPoint.height - tripodPoint.height) * ratio;
    const immediateGroundHeight = Number.isFinite(preferredGroundHeightMeters)
      ? preferredGroundHeightMeters as number
      : interpolatedHeight;

    setForegroundObjects((current) => [{
      id: current[0]?.id ?? (crypto.randomUUID?.() ?? `foreground-${Date.now()}`),
      type: "person",
      latitude: constrained.latitude,
      longitude: constrained.longitude,
      // 配置直後から表示する。2D配置時だけ後からDEM/地形高度で補正する。
      groundHeightMeters: immediateGroundHeight,
      heightCm: normalizeForegroundHeightCm(
        preferredHeightCm ?? plannedForegroundHeightCmRef.current
      ),
      enabled: true,
    }]);

    // 2D地図には表面高度がないため、この経路（source === "map-2d"、または
    // 既にDEM解決済みの"map-2d-resolved"）だけDEM/地形高度で補正する。
    // 被写体ピン・3Dクリック・3Dドラッグで取得した高さは、建物屋上や橋面を
    // 含む実際の3D表面高度なので、後からDEM地表高で上書きしてはいけない。
    if (source === "map-2d") {
      if (foregroundTerrainTimerRef.current !== null) {
        window.clearTimeout(foregroundTerrainTimerRef.current);
        foregroundTerrainTimerRef.current = null;
      }
      foregroundTerrainRequestRef.current += 1;
    } else if (source === "map-2d-resolved") {
      if (foregroundTerrainTimerRef.current !== null) {
        window.clearTimeout(foregroundTerrainTimerRef.current);
        foregroundTerrainTimerRef.current = null;
      }
      foregroundTerrainRequestRef.current += 1;
    }

    return true;
  }

  function placePersonAtSubjectPoint(): void {
    if (!subjectPoint) {
      setSearchMessage("被写体ピンを先に配置してください");
      return;
    }
    stopAllEditModes();
    if (placeForegroundAtCoordinates(
      subjectPoint.latitude,
      subjectPoint.longitude,
      subjectPoint.height,
      true,
      plannedForegroundHeightCmRef.current,
      "subject-pin"
    )) {
      setSearchMessage(`被写体ピン位置に人物を配置しました（高さ ${plannedForegroundHeightCmRef.current}cm）`);
    }
  }

  function toggleForegroundPlacement(): void {
    if (placementModeRef.current === "foreground") {
      stopPlacementMode();
      return;
    }
    if (!tripodPoint || !subjectPoint) {
      setSearchMessage("三脚ピンと被写体ピンを先に配置してください");
      return;
    }
    stopAllEditModes();
    // 2026-10-16: 被写体・三脚の配置開始と同じく、ピン設定メニューを閉じた状態にする。
    // "pin"のままだと「メニューの外を押したら配置をやめる」処理が働き、地図に触れた
    // 瞬間に人物配置が解除され、同じタップが三脚の配置として処理されていた。
    setMapTool("none");
    placementModeRef.current = "foreground";
    setForegroundPlacementActive(true);
    setSearchMessage("人物を配置する場所をタップしてください。配置後は人物をドラッグして移動できます");
  }

  function updateForegroundHeight(heightCm: number): void {
    const normalizedHeightCm = normalizeForegroundHeightCm(heightCm);
    plannedForegroundHeightCmRef.current = normalizedHeightCm;
    setPlannedForegroundHeightCm(normalizedHeightCm);
    // 配置済みの場合はCesium Entityとプレビューが同じrender cycleで即時更新される。
    setForegroundObjects((current) => current.map((object, index) =>
      index === 0 ? { ...object, heightCm: normalizedHeightCm } : object
    ));
  }

  function deleteForegroundObject(): void {
    stopPlacementMode();
    if (foregroundTerrainTimerRef.current !== null) {
      window.clearTimeout(foregroundTerrainTimerRef.current);
      foregroundTerrainTimerRef.current = null;
    }
    foregroundTerrainRequestRef.current += 1;
    setForegroundObjects([]);
    setSearchMessage("前景・中景オブジェクトを削除しました");
  }

  function toggleTripodPlacement() {
    if (placementModeRef.current === "tripod") {
      stopPlacementMode();
      setSearchMessage("三脚ピン設置を終了しました");
      return;
    }

    stopAllEditModes();
    setMapTool("none");
    setSpotSearchOpen(false);

    placementModeRef.current = "tripod";
    setTripodPlacementActive(true);
    setSearchMessage(mapDisplayMode === "3d" ? "3Dマップ上で三脚を置く表面をタップしてください" : "2D地図上で三脚を置く場所をクリックしてください。高さは自動で取得します");
  }

  async function placeTripodFromMapTap(coordinates: { latitude: number; longitude: number }): Promise<void> {
    const viewer = mapViewerRef.current;
    const candidateCalculationWasRunning = tripodCandidateCalculationStatus === "calculating";

    // 手動指定を最優先にする。候補精密計算は同じDEM/API通信を大量に使用するため、
    // そのまま並行させると手動タップの高度確定が通信待ちの後ろに並び、
    // 「タップしても三脚が置けない」ように見える。現在の探索だけを中断し、
    // 手動配置の完了後にretrySequenceで自動再開する。
    if (candidateCalculationWasRunning) {
      tripodCalculationAbortRef.current?.abort();
      setSearchMessage("三脚候補計算を一時中断し、タップした三脚位置を優先して確定しています…");
    }

    // タップした場所にすぐ仮のピンを出す（高さを取得している間、何も起きていないように
    // 見えないようにする）。三脚ピンそのもの（計算に使う値）は高さが確定してから置く。
    const pending = { kind: "tripod" as const, latitude: coordinates.latitude, longitude: coordinates.longitude };
    setDirectTapPendingPin(pending);
    setSearchMessage("タップした場所の高さを確認しています…");
    try {
      const point = viewer && !viewer.isDestroyed()
        ? await setTripodPinFromCoordinates(
            viewer,
            coordinates.latitude,
            coordinates.longitude,
            false
          )
        : await resolveGroundPoint(
            coordinates.latitude,
            coordinates.longitude,
            "三脚位置"
          );
      setTripodPoint(point);
      tripodPointRef.current = point;
      setSearchMessage(
        `三脚ピンを配置しました：${point.latitude.toFixed(6)}, ${point.longitude.toFixed(6)}`
      );
    } catch (error) {
      console.warn("2D地図タップ位置へ三脚ピンを配置できませんでした", error);
      setSearchMessage("三脚ピンの高度を取得できませんでした。通信状態を確認して再試行してください");
    } finally {
      // 連続でタップした場合、後のタップの仮ピンを消さない。
      setDirectTapPendingPin((current) => (current === pending ? null : current));
      if (candidateCalculationWasRunning) {
        // setTripodPointの反映後に新しい手動三脚位置を初期方向ヒントとして
        // 精密候補計算を再開させる。計算精度・探索式は変更しない。
        window.setTimeout(() => {
          setTripodCandidateRetrySequence((current) => current + 1);
        }, 0);
      }
    }
  }

  function handle2dMapPlacement(
    event: { clientX: number; clientY: number }
  ) {
    const placementMode = placementModeRef.current;
    if (placementMode === "none") return;
    const viewer = mapViewerRef.current;
    const mapElement = map2dStageRef.current;
    if (!mapElement) return;
    const rect = mapElement.getBoundingClientRect();
    const coordinates = coordinatesAtMapPixel(
      event.clientX - rect.left,
      event.clientY - rect.top,
      mapCenter,
      mapZoom,
      { width: rect.width, height: rect.height }
    );

    if (placementMode === "foreground") {
      openPlacementConfirm("person", async (offsetMeters) => {
        const ground = await resolveGroundPoint(
          coordinates.latitude,
          coordinates.longitude,
          "人物配置地点"
        );
        const placed = placeForegroundAtCoordinates(
          coordinates.latitude,
          coordinates.longitude,
          ground.ellipsoidalHeightMeters + offsetMeters,
          false,
          undefined,
          "map-2d-resolved"
        );
        if (!placed) {
          throw new Error("人物を配置できませんでした");
        }
        setSearchMessage("人物を配置しました。ドラッグして移動できます");
      });
    } else if (placementMode === "subject") {
      openPlacementConfirm("subject", async (offsetMeters) => {
        const rawPoint = viewer && !viewer.isDestroyed()
          ? await setSubjectPinFromCoordinates(
              viewer,
              coordinates.latitude,
              coordinates.longitude,
              "手動指定地点",
              false
            )
          : await resolveGroundPoint(
              coordinates.latitude,
              coordinates.longitude,
              "手動指定地点"
            );
        const point = offsetMeters !== 0
          ? withLensCenterHeight(rawPoint, offsetMeters, rawPoint.label)
          : rawPoint;
        if (offsetMeters !== 0 && viewer && !viewer.isDestroyed()) {
          setSubjectPinFromPosition(
            viewer,
            Cartesian3.fromDegrees(point.longitude, point.latitude, point.height),
            point.label,
            point
          );
        }
        commitManuallyPlacedSubject(point);
        setSearchMessage(
          `被写体ピンを配置しました：${point.latitude.toFixed(6)}, ${point.longitude.toFixed(6)}`
        );
      }, coordinates);
    } else {
      openPlacementConfirm("tripod", async (offsetMeters) => {
        const rawPoint = viewer && !viewer.isDestroyed()
          ? await setTripodPinFromCoordinates(
              viewer,
              coordinates.latitude,
              coordinates.longitude,
              false
            )
          : await resolveGroundPoint(
              coordinates.latitude,
              coordinates.longitude,
              "三脚位置"
            );
        const point = offsetMeters !== 0
          ? withVerticalOffset(rawPoint, offsetMeters, "三脚ピン")
          : rawPoint;
        if (offsetMeters !== 0 && viewer && !viewer.isDestroyed()) {
          setTripodPin(
            viewer,
            Cartesian3.fromDegrees(point.longitude, point.latitude, point.height),
            point
          );
        }
        setTripodPoint(point);
        setSearchMessage(
          `三脚ピンを配置しました：${point.latitude.toFixed(6)}, ${point.longitude.toFixed(6)}`
        );
      }, coordinates);
    }
  }

  function handle2dMapMeasurement(event: ReactMouseEvent<HTMLButtonElement>): void {
    const mapElement = map2dStageRef.current;
    if (!mapElement) return;
    const rect = mapElement.getBoundingClientRect();
    const coordinates = coordinatesAtMapPixel(
      event.clientX - rect.left,
      event.clientY - rect.top,
      mapCenter,
      mapZoom,
      { width: rect.width, height: rect.height }
    );
    const point: GroundPoint = {
      ...coordinates,
      height: 0,
      label: "2D地図計測点",
    };

    if (!mapMeasureStart || mapMeasureDistanceMeters !== null) {
      setMapMeasureStart(point);
      setMapMeasureDistanceMeters(null);
      setSearchMessage("2点目をタップしてください");
      return;
    }

    setMapMeasureDistanceMeters(
      calculateKarneySurfaceDistanceMeters(mapMeasureStart, point)
    );
    setMapMeasureStart(null);
  }

  function toggleMapMeasurement(): void {
    if (mapMeasuring) {
      setMapMeasuring(false);
      setMapMeasureStart(null);
      setMapMeasureDistanceMeters(null);
      return;
    }
    stopAllEditModes();
    setMapTool("none");
    setMapMeasureStart(null);
    setMapMeasureDistanceMeters(null);
    setMapMeasuring(true);
    setSearchMessage("2D地図を2回タップして、地表距離を計測してください");
  }

  function openMapFullscreen() {
    void enterElementFullscreen(mapSectionRef.current);
  }

  function publishCurrentLocationMessage(
    message: string,
    autoHide = true
  ): void {
    setSearchMessage(message);
    setCurrentLocationMessage(message);
    if (currentLocationMessageTimerRef.current !== null) {
      window.clearTimeout(currentLocationMessageTimerRef.current);
      currentLocationMessageTimerRef.current = null;
    }
    if (autoHide) {
      currentLocationMessageTimerRef.current = window.setTimeout(() => {
        currentLocationMessageTimerRef.current = null;
        setCurrentLocationMessage("");
      }, 7_000);
    }
  }

  function closeCurrentLocationNotice(): void {
    if (currentLocationMessageTimerRef.current !== null) {
      window.clearTimeout(currentLocationMessageTimerRef.current);
      currentLocationMessageTimerRef.current = null;
    }
    setCurrentLocationMessage("");
    setCurrentLocationPermissionDenied(false);
    setCurrentLocationSettingsTarget("app");
  }

  function handleLocationPermissionDenied(): void {
    setCurrentLocationPermissionDenied(true);
    setCurrentLocationSettingsTarget("app");
    publishCurrentLocationMessage(
      `現在地の使用が許可されていません。${locationPermissionInstructions()}`,
      false
    );
  }

  async function openLocationSettingsFromNotice(): Promise<void> {
    try {
      const settingsOpened = currentLocationSettingsTarget === "system-location"
        ? await openNativeSystemLocationSettings()
        : await openNativeLocationSettings();
      if (settingsOpened) {
        publishCurrentLocationMessage(
          currentLocationSettingsTarget === "system-location"
            ? "Androidの位置情報設定を開きました。「位置情報を使用」をONにしてからアプリへ戻り、現在地を再実行してください"
            : "AstroSightの設定画面を開きました。位置情報を許可してからアプリへ戻り、現在地を再実行してください",
          false
        );
        return;
      }
    } catch (error) {
      console.warn("アプリ個別設定への移動に失敗しました", error);
    }
    // Web/PWAからはOSのアプリ個別設定やChromeのサイト権限を
    // 確実に直接開けないため、対象サイトを明記した操作手順を表示する。
    publishCurrentLocationMessage(locationPermissionInstructions(), false);
  }

  async function showCurrentLocation() {
    if (currentLocationPending) return;
    const nativeAndroid = isNativeAndroidApp();
    if (!nativeAndroid && !window.isSecureContext) {
      publishCurrentLocationMessage("現在地はHTTPS接続でのみ取得できます");
      return;
    }
    if (!nativeAndroid && !navigator.geolocation) {
      publishCurrentLocationMessage("この端末またはブラウザでは現在地を取得できません");
      return;
    }

    const requestId = ++currentLocationRequestRef.current;
    setCurrentLocationPending(true);
    setMapTool("none");
    stopAllEditModes();
    setSpotSearchOpen(false);
    setCurrentLocationPermissionDenied(false);
    setCurrentLocationSettingsTarget("app");
    const initialPermissionState = await geolocationPermissionState();
    publishCurrentLocationMessage(
      nativeAndroid
        ? initialPermissionState === "granted"
          ? "Androidから現在地を取得しています…"
          : "Androidの位置情報権限を確認しています…"
        : isInstalledWebApp() &&
        locationSettingsPlatform() === "android" &&
        initialPermissionState !== "granted"
        ? "インストール版の位置情報権限を確認しています。Androidのアプリ権限欄に位置情報が表示されない場合は、Chromeのサイト権限で許可します…"
        : "現在地を取得しています…",
      false
    );

    try {
      // Androidネイティブ版ではCapacitorがOSの実行時権限を要求する。
      // Web/PWA版は同じ関数内で従来のGeolocation APIへ切り替わる。
      let position: DeviceLocation;
      try {
        // まずGPSを優先する。屋内などでタイムアウトした場合は、
        // Wi-Fi・基地局を利用する低精度取得へ自動的に切り替える。
        position = await getDeviceCurrentPosition({
          enableHighAccuracy: true,
          timeout: 15_000,
          maximumAge: 60_000,
        });
      } catch (firstError) {
        if (
          firstError instanceof DeviceLocationError &&
          (
            firstError.failure === "permission-denied" ||
            firstError.failure === "location-disabled"
          )
        ) {
          throw firstError;
        }
        publishCurrentLocationMessage(
          "GPSで取得できないため、通常精度で再取得しています…",
          false
        );
        position = await getDeviceCurrentPosition({
          enableHighAccuracy: false,
          timeout: 15_000,
          maximumAge: 300_000,
        });
      }

      if (requestId !== currentLocationRequestRef.current) return;
      const { latitude, longitude, accuracy } = position;
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        throw new Error("取得した座標が正しくありません");
      }

      const center = { latitude, longitude };
      setCurrentLocationPermissionDenied(false);
      mapCenterRef.current = center;
      // 新しいオブジェクトを必ず設定し、2D iframe・オーバーレイも再描画させる。
      setMapCenter({ latitude: center.latitude, longitude: center.longitude });
      if (mapDisplayMode === "3d") {
        const viewer = mapViewerRef.current;
        if (viewer && !viewer.isDestroyed()) {
          flyMapToTarget(viewer, center.latitude, center.longitude, 0);
        }
      }

      const accuracyText = Number.isFinite(accuracy)
        ? `（精度 約${Math.max(1, Math.round(accuracy))}m）`
        : "";
      const precisionText = position.precision === "approximate"
        ? "（Androidの概算位置。正確な位置情報をONにすると精度が上がります）"
        : "";
      publishCurrentLocationMessage(
        `現在地を地図の中心へ移動しました${accuracyText}${precisionText}`
      );
    } catch (error) {
      if (requestId !== currentLocationRequestRef.current) return;
      if (error instanceof DeviceLocationError) {
        if (error.failure === "permission-denied") {
          handleLocationPermissionDenied();
        } else if (error.failure === "location-disabled") {
          setCurrentLocationPermissionDenied(true);
          setCurrentLocationSettingsTarget("system-location");
          publishCurrentLocationMessage(
            "Android端末の位置情報サービスがOFFです。位置情報設定を開いて「位置情報を使用」をONにしてください",
            false
          );
        } else if (error.failure === "timeout") {
          publishCurrentLocationMessage(
            "現在地の取得がタイムアウトしました。端末の位置情報を確認して再試行してください"
          );
        } else {
          publishCurrentLocationMessage(
            "現在地を取得できませんでした。端末の位置情報を確認して再試行してください"
          );
        }
      } else {
        console.warn("現在地を取得できませんでした", error);
        publishCurrentLocationMessage("現在地を取得できませんでした。端末の位置情報を確認して再試行してください");
      }
    } finally {
      if (requestId === currentLocationRequestRef.current) {
        setCurrentLocationPending(false);
      }
    }
  }

  function showSubjectOnMap() {
    if (!subjectPoint) {
      setSearchMessage("被写体ピンを先に配置してください");
      return;
    }
    const center = {
      latitude: subjectPoint.latitude,
      longitude: subjectPoint.longitude,
    };
    mapCenterRef.current = center;
    setMapCenter(center);
    if (mapDisplayMode === "3d") {
      const viewer = mapViewerRef.current;
      if (viewer && !viewer.isDestroyed()) {
        flyMapToTarget(viewer, subjectPoint.latitude, subjectPoint.longitude, subjectPoint.height);
      }
    }
    setSearchMessage("被写体を地図の中心へ移動しました");
  }

  function showTripodOnMap() {
    if (!tripodPoint) {
      setSearchMessage("三脚ピンを先に配置してください");
      return;
    }
    const center = {
      latitude: tripodPoint.latitude,
      longitude: tripodPoint.longitude,
    };
    mapCenterRef.current = center;
    setMapCenter(center);
    if (mapDisplayMode === "3d") {
      const viewer = mapViewerRef.current;
      if (viewer && !viewer.isDestroyed()) {
        flyMapToTarget(viewer, tripodPoint.latitude, tripodPoint.longitude, tripodPoint.height);
      }
    }
    setSearchMessage("三脚ピンを地図の中心へ移動しました");
  }

  function openSubjectInGoogleMaps() {
    if (!subjectPoint) {
      setSearchMessage("被写体ピンを先に配置してください");
      return;
    }
    const query = `${subjectPoint.latitude.toFixed(8)},${subjectPoint.longitude.toFixed(8)}`;
    const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
    window.open(url, "_blank", "noopener,noreferrer");
    setSearchMessage("被写体ピンの場所をGoogleマップへ送りました");
  }

  function openTripodInGoogleMaps() {
    if (!tripodPoint) {
      setSearchMessage("三脚ピンを先に配置してください");
      return;
    }
    const query = `${tripodPoint.latitude.toFixed(8)},${tripodPoint.longitude.toFixed(8)}`;
    const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
    window.open(url, "_blank", "noopener,noreferrer");
    setSearchMessage("三脚ピンの場所をGoogle Mapsへ送りました");
  }

  function get3dMapCenter(viewer: Viewer): { latitude: number; longitude: number } | null {
    if (viewer.isDestroyed()) return null;
    const canvas = viewer.scene.canvas;
    const centerPixel = new Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2);
    const surface = pickSceneSurfacePosition(viewer, centerPixel);
    if (surface) {
      const cartographic = Cartographic.fromCartesian(surface);
      if (cartographic) {
        return {
          latitude: CesiumMath.toDegrees(cartographic.latitude),
          longitude: CesiumMath.toDegrees(cartographic.longitude),
        };
      }
    }
    const cameraPosition = viewer.camera.positionCartographic;
    if (!cameraPosition) return null;
    return {
      latitude: CesiumMath.toDegrees(cameraPosition.latitude),
      longitude: CesiumMath.toDegrees(cameraPosition.longitude),
    };
  }

  function toggleMapDisplayMode(): void {
    if (mapDisplayMode === "3d") {
      const viewer = mapViewerRef.current;
      if (viewer && !viewer.isDestroyed()) {
        const center = get3dMapCenter(viewer);
        if (center) {
          mapCenterRef.current = center;
          setMapCenter(center);
        }
      }
      setMapDisplayMode("2d");
      return;
    }

    const center = mapCenterRef.current;
    setMapDisplayMode("3d");
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const viewer = mapViewerRef.current;
        if (!viewer || viewer.isDestroyed()) return;
        viewer.resize();
        flyMapToTarget(viewer, center.latitude, center.longitude, 0);
      });
    });
  }

  function zoomMap(direction: "in" | "out") {
    if (mapDisplayMode === "3d") {
      const viewer = mapViewerRef.current;
      if (viewer && !viewer.isDestroyed()) {
        const height = Math.max(1, viewer.camera.positionCartographic?.height ?? 1000);
        const amount = Math.max(10, Math.min(height * 0.28, 5000000));
        if (direction === "in") viewer.camera.zoomIn(amount);
        else viewer.camera.zoomOut(amount);
        viewer.scene.requestRender();
      }
      return;
    }
    setMapZoom((current) =>
      Math.min(20, Math.max(3, current + (direction === "in" ? 1 : -1)))
    );
  }

  function changePreviewFocalLength(value: number) {
    const focalLengthMm = Math.min(
      FOCAL_LENGTH_MAX,
      Math.max(FOCAL_LENGTH_MIN, Math.round(value))
    );
    setCameraSettings((current) => ({ ...current, focalLengthMm }));
  }

  const openArTransitSearch = useCallback(async () => {
    if (!subjectPoint) {
      setSearchMessage("被写体を設定してください");
      return;
    }
    if (!arCameraOpen) return;
    const location = arTracking.location;
    if (!location) {
      setSearchMessage("現在地を取得してから検索してください");
      return;
    }
    // GPSが高度を取得できない端末・状況では、地形データ（DEM）から
    // その地点の標高を求める。0mへ単純フォールバックすると、山地等で
    // 検索基準の高度が実際の地表から大きくズレるため。
    const height = location.altitudeMeters ?? (
      await resolveGroundPoint(location.latitude, location.longitude, "AR検索開始位置")
        .then((point) => point.height)
        .catch(() => 0)
    );
    // GPSの揺れで検索基準が動かないよう、検索ボタンを押した瞬間の現在地を固定する。
    setArSearchTripod({
      latitude: location.latitude,
      longitude: location.longitude,
      height,
      label: "AR検索開始位置",
    });

    // ARカメラの実FOVを、既存のフルサイズ基準検索へ等価焦点距離として渡す。
    // 実焦点距離そのものを流用するとセンサーサイズ差で画角が破綻するため、FOVから換算する。
    if (arCameraProjection) {
      const hFovRad = arCameraProjection.horizontalFovDeg * Math.PI / 180;
      const vFovRad = arCameraProjection.verticalFovDeg * Math.PI / 180;
      const equivalentFocalLength = 36 / (2 * Math.tan(hFovRad / 2));
      const safeFocalLength = Math.min(
        FOCAL_LENGTH_MAX,
        Math.max(FOCAL_LENGTH_MIN, equivalentFocalLength)
      );
      const aspect = Math.tan(hFovRad / 2) / Math.max(1e-9, Math.tan(vFovRad / 2));
      setArSearchCameraSettings({ ...cameraSettings, focalLengthMm: safeFocalLength });
      setArSearchAspectRatio(Number.isFinite(aspect) && aspect > 0 ? aspect : previewAspectRatio);
    } else {
      setArSearchCameraSettings(null);
      setArSearchAspectRatio(null);
    }
    setCelestialTransitSearchOpen(true);
  }, [
    arCameraOpen,
    arCameraProjection,
    arTracking.location,
    cameraSettings,
    previewAspectRatio,
    setSearchMessage,
    subjectPoint,
  ]);

  function placeTripodAtDisplayedCandidate() {
    if (displayedTripodCandidates.length === 0) return;
    if (displayedTripodCandidates.length === 1) {
      selectTripodCandidate(displayedTripodCandidates[0]);
      return;
    }
    setTripodCandidateSelectionOpen(true);
  }

  const [pendingPreliminaryCandidate, setPendingPreliminaryCandidate] =
    useState<TripodCandidate | null>(null);

  function selectTripodCandidate(candidate: TripodCandidate) {
    // 2026-08-28追記: 「候補点計算中」の暫定候補（地形未確認の理論値）を
    // そのまま設置すると、実際には建物や崖の上など、不正確な場所を
    // 指している可能性がある。確認を一度挟み、同意した場合だけ設置する。
    // 三脚を設置しても、裏側で進行中の精密計算（calculateTripodCandidates）
    // は止めない（このダイアログは表示だけの分岐で、計算処理には一切
    // 触れていないため、自然に両立する）。
    if (candidate.solutionType === "preliminary") {
      setTripodCandidateSelectionOpen(false);
      setPendingPreliminaryCandidate(candidate);
      return;
    }
    placeTripodAtCandidateConfirmed(candidate);
  }

  function placeTripodAtCandidateConfirmed(candidate: TripodCandidate) {
    const viewer = mapViewerRef.current;
    setTripodCandidateSelectionOpen(false);
    stopAllEditModes();
    const point = viewer && !viewer.isDestroyed()
      ? setTripodPin(
          viewer,
          Cartesian3.fromDegrees(
            candidate.longitude,
            candidate.latitude,
            candidate.height
          )
        )
      : {
          latitude: candidate.latitude,
          longitude: candidate.longitude,
          height: candidate.height,
          label: "三脚位置",
        };
    setTripodPoint(point);
    setMapCenter({ latitude: point.latitude, longitude: point.longitude });
    setSearchMessage(candidate.solutionType === "direction-only"
      ? `${candidate.label}の方位上にある三脚確認地点へ移動しました（距離 ${Math.round(candidate.distanceMeters)}m）。プレビューと現地の見通しを確認してください`
      : candidate.solutionType === "preliminary"
        ? `${candidate.label}の概算地点へ移動しました（距離 ${Math.round(candidate.distanceMeters)}m）。精密な地形確認が完了次第、位置が自動で更新されます`
        : `${candidate.label}の地形交点候補へ移動しました（距離 ${Math.round(candidate.distanceMeters)}m）。構図はプレビューで確認してください`
    );
    // 三脚候補の最終配置は、通常の手動三脚ピン／プレビューと同じ
    // resolveGroundPoint() を唯一の地表高解決経路として使用する。
    // 2026-08-30: 探索側も既定 terrainSampler を sampleWorldTerrain に統一したため、
    // aligned候補だけ candidate.height を優先して差し戻す補正は廃止した。
    // これにより「探索時の高さ」と「実プレビュー時の高さ」を同じForward Model
    // から得る。direction-only / preliminary の0mフォールバックもここで正式解決する。
    const requestId = ++geoidBackfillRequestRef.current;
    void resolveGroundPoint(candidate.latitude, candidate.longitude, candidate.label)
      .then((resolved) => {
        if (requestId !== geoidBackfillRequestRef.current) return;
        setTripodPoint((current) =>
          current && current.latitude === point.latitude && current.longitude === point.longitude
            ? resolved
            : current
        );
      })
      .catch((error: unknown) => {
        console.warn("三脚候補の標高を確定できませんでした", error);
      });
  }


  // 開発用: #landmark-height-audit で登録スポットの高さ実測パネルを開く。
  const landmarkHeightAuditRequested = typeof window !== "undefined" &&
    window.location.hash === "#landmark-height-audit";
  const dynamicSpotCompletedBearings = dynamicSpotUi
    ? dynamicSpotUi.phase === "syncing-device" || dynamicSpotUi.phase === "complete"
      ? dynamicSpotUi.spot.bearingCount
      : dynamicSpotUi.spot.completedBearings ?? 0
    : 0;
  const dynamicSpotStatusText = dynamicSpotUi
    ? dynamicSpotUi.phase === "generating"
      ? "スポットデータ生成中"
      : dynamicSpotUi.phase === "syncing-device"
        ? "スポットデータ保存中"
        : dynamicSpotUi.phase === "complete"
          ? "スポットデータ作成完了"
          : dynamicSpotUi.phase === "pending-pc"
            ? "データ接続待ち・自動再開"
            : "バックグラウンドで自動再試行中"
    : "";

  return (
    <main className="app" data-ar-tracking={arTracking.location || arTracking.orientation ? "active" : "idle"}>
      {landmarkHeightAuditRequested && (
        <LandmarkHeightAuditPanel getViewer={() => mapViewerRef.current ?? null} />
      )}
      <TopSettingsBar
        settings={cameraSettings}
        onChange={setCameraSettings}
        onOpenSavedPlans={() => {
          setProjects(loadProjects());
          setSavedPlansOpen(true);
        }}
        onSaveCurrentPlan={saveCurrentComposition}
        onOpenCalendar={() => { setProjects(loadProjects()); setCalendarOpen(true); }}
        onOpenMoonAgeCalendar={openMoonAgeCalendar}
        onOpenArCamera={() => {
          // iOSではDeviceOrientation権限要求をユーザー操作の同期チェーン内で行う必要がある。
          void requestArOrientationPermissionFromUserGesture().finally(() => setArCameraOpen(true));
        }}
        onOpenFreeView={() => {
          // 開いた瞬間の設定をコピーして渡す。端末センサーの許可は求めない。
          setFreeViewSession({
            observer: tripodPoint,
            focalLengthMm: cameraSettings.focalLengthMm,
            lensCenterHeightMeters: cameraSettings.lensCenterHeightMeters,
            dateTimeLocal,
            timeZone,
            searchCenter: tripodPoint
              ? { latitude: tripodPoint.latitude, longitude: tripodPoint.longitude }
              : mapCenterRef.current,
          });
        }}
        onOpenMap3D={toggleMapDisplayMode}
        mapDisplayMode={mapDisplayMode}
        precisionSettings={precisionSettings}
        onPrecisionSettingsChange={setPrecisionSettings}
        cesiumIonConnected={cesiumIonConnected}
        onConnectCesiumIon={requestCesiumIonConnection}
        onDisconnectCesiumIon={handleDisconnectCesiumIon}
      />
      {freeViewSession && (
        <Suspense fallback={null}>
          <FreeViewScreen
            getViewer={getMapViewer}
            viewerReady={mapReady}
            viewerAttached={freeViewAttached}
            onHostElement={setFreeViewHost}
            initialObserver={freeViewSession.observer}
            initialFocalLengthMm={freeViewSession.focalLengthMm}
            initialLensCenterHeightMeters={freeViewSession.lensCenterHeightMeters}
            initialDateTimeLocal={freeViewSession.dateTimeLocal}
            initialTimeZone={freeViewSession.timeZone}
            calculationMode={calculationMode}
            searchCenter={freeViewSession.searchCenter}
            googleRequested={precisionSettings.accuracyMode === "highest"}
            cesiumIonConnected={cesiumIonConnected}
            onConnectCesiumIon={requestCesiumIonConnection}
            mapStatus={status}
            onClose={() => setFreeViewSession(null)}
          />
        </Suspense>
      )}
      {arCameraOpen && (
        <Suspense fallback={null}>
          <ArCameraScreen
            open={arCameraOpen}
            dateTimeLocal={dateTimeLocal}
            timeZone={timeZone}
            calculationMode={calculationMode}
            refractionWeather={previewRefractionWeather}
            timelineLocation={tripodPoint ?? subjectPoint}
            visibility={celestialVisibility}
            celestialMenuOpen={celestialMenuOpen}
            lightPollutionEnabled={lightPollutionEnabled}
            subjectAvailable={Boolean(subjectPoint)}
            subjectPoint={subjectPoint}
            accuracyMode={precisionSettings.accuracyMode}
            cesiumIonToken={arCesiumIonToken}
            lensCenterHeightMeters={cameraSettings.lensCenterHeightMeters}
            onClose={() => setArCameraOpen(false)}
            onSaveCurrentPlan={saveCurrentCompositionFromAr}
            onChangeDateTime={setDateTimeLocal}
            onInteractionChange={setTimelineInteracting}
            onToggleCelestialMenu={() => setCelestialMenuOpen((current) => !current)}
            onChangeVisibility={setCelestialVisibility}
            onChangeLightPollution={setLightPollutionEnabled}
            onRequestSearch={openArTransitSearch}
            onCameraProjectionChange={setArCameraProjection}
            onTrackingChange={setArTracking}
          />
        </Suspense>
      )}

      <section
        ref={previewSectionRef}
        className="preview-section"
      >
        <div
          className={`preview-imaging-frame frame-${previewFrameMode}`}
          style={previewImagingFrameStyle}
        >
          {/* 2026-09-02追記: mapRefのCesiumコンテナは常にこの位置へ
              ポータルで描画する。3Dマップ画面（後述）を開いている間は
              previewMapHostElement自体をCSSで見えなくし、代わりに
              map3DHostElement側（全画面）へポータル先を切り替える
              （後述のuseEffect）。ポータル先を切り替えるだけなので、
              Cesiumインスタンス・WebGLコンテキストは維持される。 */}
          <div ref={previewMapHostRef} className="preview-renderer-host" />
          {mapDisplayMode === "3d" && !previewDualViewerActive && (
            // 2026-09-04追記: Cesiumキャンバスは1つしかなく、3D地図表示中は
            // 下部の地図欄へ移っているため、プレビュー欄はこの間なにも
            // 描画されず単に空欄に見えていた（「プレビューが表示されない」
            // という報告の原因）。見た目上壊れているように見えないよう、
            // 状態を説明するプレースホルダーを表示する。あわせて、負荷増を
            // 許容のうえ2つ目のViewerでプレビューを同時表示するボタンも置く。
            <div className="preview-3d-map-placeholder" role="status">
              <p>
                地図を3D表示中はプレビューを一時停止しています。
              </p>
              <button type="button" onClick={() => setPreviewDualViewerActive(true)}>
                プレビューを表示（データ通信・端末負荷が増えます）
              </button>
              <button type="button" className="preview-3d-map-placeholder-secondary" onClick={toggleMapDisplayMode}>
                2D地図に戻してプレビューを再開
              </button>
            </div>
          )}
          {mapDisplayMode === "3d" && previewDualViewerActive && !previewSecondaryViewerReady && (
            <div className="preview-3d-map-placeholder" role="status">
              <p>{previewSecondaryViewerStatus || "プレビュー用の3Dデータを読み込み中…"}</p>
            </div>
          )}
          {mapDisplayMode === "3d" && previewDualViewerActive && (
            <button
              type="button"
              className="preview-dual-viewer-stop"
              onClick={() => setPreviewDualViewerActive(false)}
            >
              プレビューを終了
            </button>
          )}
          <canvas
            ref={previewCanvasRef}
            className="preview-canvas"
          />

          {/* 2026-09-05追記（実機報告：「プレビューを表示」タップしても
              無反応）: PreviewGestureLayerは常時レンダリングされ、
              z-index:22でプレビュー全面を覆っていたため、その下にある
              このプレースホルダーのボタン（z-index:5）へのタップを
              全て奪っていた。実際に操作できる映像が無い間
              （3D地図表示中、かつ同時表示の準備ができていない間）は
              ジェスチャー層自体を描画しないようにし、タップがボタンへ
              正しく届くようにする。 */}
          {!(mapDisplayMode === "3d" && !previewSecondaryViewerReady) && (
            <PreviewGestureLayer
              focalLengthMm={cameraSettings.focalLengthMm}
              minFocalLengthMm={FOCAL_LENGTH_MIN}
              maxFocalLengthMm={FOCAL_LENGTH_MAX}
              aspectRatio={previewAspectRatio}
              onChangeFocalLength={changePreviewFocalLength}
              onPan={(azimuthDeltaDegrees, altitudeDeltaDegrees) => {
                setPreviewViewCorrection((current) => ({
                  azimuthDegrees: current.azimuthDegrees + azimuthDeltaDegrees,
                  altitudeDegrees: Math.min(
                    89,
                    Math.max(-89, current.altitudeDegrees + altitudeDeltaDegrees)
                  ),
                }));
              }}
              measuring={previewMeasuring}
              onMeasureTap={handlePreviewMeasureTap}
              subjectPicking={previewSubjectPicking}
              onSubjectTap={(xPercent, yPercent) => void handlePreviewSubjectTap(xPercent, yPercent)}
            />
          )}

          {previewSubjectPicking && (
            <div className="preview-subject-pick-instruction" role="status">
              正式な被写体にする3D表面をタップ
            </div>
          )}

          <PreviewMeasurementOverlay
            points={previewMeasurePoints}
            distanceMeters={previewMeasureDistanceMeters}
          />

          <CelestialOverlay
            points={celestialPoints}
            // 2026-10-05変更（明示指示により）: 上部プレビューには地図用の
            // 補助線（三脚候補線・地上線・視線の白線）を出さず、天体が通る線
            // だけを黄色で描画する。
            tracks={previewCelestialTracksForNow}
            trackTone="yellow"
            milkyWayPath={visibleMilkyWayPath}
            visibility={celestialVisibility}
            occlusion={celestialOcclusion}
            discOpacity={celestialDragOpacity}
          />

          <ForegroundPreviewOverlay
            object={foregroundObject}
            tripod={tripodPoint}
            subject={subjectPoint}
            camera={cameraSettings}
            aspectRatio={previewAspectRatio}
            calculationMode={calculationMode}
            viewCorrection={previewViewCorrection}
          />

          {previewSubjectPinScreenPoint && !foregroundOverlapsSubjectPin && (
            <div
              className="preview-subject-pin"
              style={{
                left: `${previewSubjectPinScreenPoint.xPercent}%`,
                top: `${previewSubjectPinScreenPoint.yPercent}%`,
              }}
              aria-hidden="true"
            >
              <svg viewBox="0 0 28 40">
                <path d="M14 39C11 32 2 24 2 14A12 12 0 0 1 26 14c0 10-9 18-12 25Z" />
                <circle cx="14" cy="14" r="4.5" />
              </svg>
            </div>
          )}
        </div>

        <PreviewStatus ready={previewReady} />

        <PreviewChrome
          frameMode={previewFrameMode}
          onChangeFrameMode={setPreviewFrameMode}
          onZoomIn={() =>
            changePreviewFocalLength(cameraSettings.focalLengthMm * 1.14)
          }
          onZoomOut={() =>
            changePreviewFocalLength(cameraSettings.focalLengthMm * 0.88)
          }
          onResetToSubject={() => setPreviewViewCorrection(DEFAULT_CAMERA_VIEW_CORRECTION)}
          measuring={previewMeasuring}
          onToggleMeasuring={() => {
            setPreviewSubjectPicking(false);
            setPreviewMeasuring((current) => !current);
            setPreviewMeasurePoints([]);
          }}
          subjectPicking={previewSubjectPicking}
          onToggleSubjectPicking={() => {
            if (!previewReady) {
              setSearchMessage("三脚ピンと被写体周辺位置を設定してから、正式な3D位置を指定してください");
              return;
            }
            setPreviewMeasuring(false);
            setPreviewMeasurePoints([]);
            setPreviewSubjectPicking((current) => !current);
          }}
        />

        <div className="preview-celestial-toolbar">
          <label className="celestial-drag-opacity-control">
            <span>天体透明度</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={celestialDragOpacity}
              onChange={(event) => setCelestialDragOpacity(Number(event.target.value))}
              aria-label="天体の透明度（時間移動中）"
            />
          </label>

          <CelestialMenu
            open={celestialMenuOpen}
            visibility={celestialVisibility}
            onToggleOpen={() =>
              setCelestialMenuOpen((current) => !current)
            }
            onChangeVisibility={setCelestialVisibility}
            lightPollutionEnabled={lightPollutionEnabled}
            onChangeLightPollution={setLightPollutionEnabled}
          />
        </div>

        <div className="preview-load-status">
          {previewStatus}
        </div>
      </section>

      <TimelinePanel
        dateTimeLocal={dateTimeLocal}
        location={tripodPoint ?? subjectPoint}
        timeZone={timeZone}
        calculationMode={calculationMode}
        refractionWeather={previewRefractionWeather}
        onChangeDateTime={setDateTimeLocal}
        onOpenTransitSearch={openCelestialTransitSearch}
        onInteractionChange={setTimelineInteracting}
      />

      <section ref={mapSectionRef} className="map-section">
        <div
          ref={map2dStageRef}
          className="map-2d-stage active"
        >
          {mapDisplayMode === "2d" ? (
            <MapLibre2DMap
              center={mapCenter}
              zoom={mapZoom}
              mapType={mapType}
              onViewChange={({ center, zoom }) => {
                mapCenterRef.current = center;
                setMapCenter(center);
                setMapZoom(zoom);
              }}
              onTap={(coordinates) => {
                if (subjectPlacementActive || tripodPlacementActive || foregroundPlacementActive || mapMeasuring) return;
                void placeTripodFromMapTap(coordinates);
              }}
              onError={(message) => setSearchMessage(message)}
            />
          ) : (
            // 2026-09-02追記: 3D表示中はMapLibreの代わりに、プレビューと
            // 共有しているCesiumコンテナ（mapRef）をこの位置へ移して表示する
            // （前述のuseEffect）。タップでの三脚配置・ダブルタップズームも
            // 同じuseEffect内で有効化される。
            <div ref={map3DHostRef} className="map-3d-stage-host" />
          )}
          {mapDisplayMode === "2d" && lightPollutionEnabled && celestialVisibility.milkyWay && (
            <LightPollutionTileOverlay
              center={mapCenter}
              zoom={mapZoom}
              size={mapSize}
            />
          )}
          {mapDisplayMode === "2d" && (
          <Map2DOverlay
              center={mapCenter}
              zoom={mapZoom}
              size={mapSize}
              subject={subjectPoint}
              tripod={tripodPoint}
              pendingPin={pendingPin2d}
              tripodSubjectDistanceMeters={metrics?.distanceMeters ?? null}
              points={celestialPoints}
              tracks={celestialTracks}
              milkyWayPath={visibleMilkyWayPath}
              visibility={celestialVisibility}
              candidates={displayedTripodCandidates}
              candidateRiseSetArcs={tripodCandidateRiseSetArcs}
              tripodSearchLines={tripodSearchLines}
              foregroundObject={foregroundObject}
              foregroundEditing={foregroundPlacementActive}
              tripodCandidatesCalculating={tripodCandidateCalculationStatus === "calculating"}
              onMoveForeground={(coordinates) => {
                const requestId = ++foregroundTerrainRequestRef.current;
                setSearchMessage("人物移動先の地形高度を取得しています…");
                void resolveGroundPoint(
                  coordinates.latitude,
                  coordinates.longitude,
                  "人物移動先"
                ).then((ground) => {
                  if (requestId !== foregroundTerrainRequestRef.current) return;
                  placeForegroundAtCoordinates(
                    coordinates.latitude,
                    coordinates.longitude,
                    ground.ellipsoidalHeightMeters,
                    false,
                    undefined,
                    "map-2d-resolved"
                  );
                  setSearchMessage("人物位置を更新しました");
                }).catch((error: unknown) => {
                  if (requestId !== foregroundTerrainRequestRef.current) return;
                  console.warn("人物移動先の高度を取得できませんでした", error);
                  setSearchMessage("地形高度を取得できないため人物位置を変更できません");
                });
              }}
              onSelectCandidate={selectTripodCandidate}
          />
          )}
        </div>
        {mapDisplayMode === "2d" &&
          (subjectPlacementActive || tripodPlacementActive || foregroundPlacementActive) && (
            <button
              type="button"
              className="map-2d-placement-layer"
              onClick={handle2dMapPlacement}
              aria-label={
                subjectPlacementActive
                  ? "被写体ピンを置く地点を選択"
                  : tripodPlacementActive
                    ? "三脚ピンを置く地点を選択"
                    : "人物を配置する場所を選択"
              }
            >
              <span>
                {subjectPlacementActive ? "被写体" : tripodPlacementActive ? "三脚" : "人物"}を置く地面をクリック
              </span>
            </button>
        )}
        {mapDisplayMode === "2d" && mapMeasuring && (
          <button
            type="button"
            className="map-2d-placement-layer map-2d-measurement-layer"
            onClick={handle2dMapMeasurement}
            aria-label="2D地図の距離を計測"
          >
            <span>{mapMeasureStart ? "2点目をタップ" : "1点目をタップ"}</span>
          </button>
        )}

        <div className={foregroundPlacementActive ? "map-controls-layer foreground-placement-mode" : "map-controls-layer"}>
            <div className="map-native-top-left-mask" aria-hidden="true" />
            <div className="map-left-controls">
              {mapDisplayMode === "2d" ? (
                <div className="map-tool-rail" aria-label="地図表示ツール">
                  <button type="button" className={mapType === "roadmap" ? "active" : ""} aria-pressed={mapType === "roadmap"} onClick={() => setMapType("roadmap")}><span>▣</span><small>通常地図</small></button>
                  <button type="button" className={mapType === "satellite" ? "active" : ""} aria-pressed={mapType === "satellite"} onClick={() => setMapType("satellite")}><span>▧</span><small>航空写真</small></button>
                  <button
                    type="button"
                    ref={pinToolButtonRef}
                    className={`map-pin-tool-button${mapTool === "pin" ? " active" : ""}`}
                    aria-label="ピン配置"
                    onClick={() => {
                      setSpotSearchOpen(false);
                      stopAllEditModes();
                      setMapTool((current) => current === "pin" ? "none" : "pin");
                    }}
                  >
                    <span className="map-pin-tool-icon" aria-hidden="true">
                      <img src="/app-icon.svg" alt="" />
                      <svg className="map-pin-tool-marker" viewBox="0 0 24 32" focusable="false" aria-hidden="true">
                        <path d="M12 1.5C6.75 1.5 2.5 5.75 2.5 11c0 7.1 9.5 19.5 9.5 19.5S21.5 18.1 21.5 11C21.5 5.75 17.25 1.5 12 1.5Z" />
                        <circle cx="12" cy="11" r="3.6" />
                      </svg>
                    </span>
                    <small>ピン配置</small>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  ref={pinToolButtonRef}
                  className={`map-pin-tool-button map-3d-pin-tool-button${mapTool === "pin" ? " active" : ""}`}
                  aria-label="ピン配置"
                  onClick={() => {
                    setSpotSearchOpen(false);
                    stopAllEditModes();
                    setMapTool((current) => current === "pin" ? "none" : "pin");
                  }}
                >
                  <span className="map-pin-tool-icon" aria-hidden="true">
                    <img src="/app-icon.svg" alt="" />
                    <svg className="map-pin-tool-marker" viewBox="0 0 24 32" focusable="false" aria-hidden="true">
                      <path d="M12 1.5C6.75 1.5 2.5 5.75 2.5 11c0 7.1 9.5 19.5 9.5 19.5S21.5 18.1 21.5 11C21.5 5.75 17.25 1.5 12 1.5Z" />
                      <circle cx="12" cy="11" r="3.6" />
                    </svg>
                  </span>
                  <small>ピン配置</small>
                </button>
              )}

              <div className="map-zoom-control">
                <button type="button" aria-label="地図を拡大" onClick={() => zoomMap("in")}>＋</button>
                <button type="button" aria-label="地図を縮小" onClick={() => zoomMap("out")}>−</button>
              </div>
            </div>

            <div className="map-search-control">
              <button
                type="button"
                className="map-search-toggle"
                onClick={() => {
                  stopAllEditModes();
                  setMapTool("none");
                  setSpotSearchOpen(true);
                }}
              >
                <span aria-hidden="true">⌕</span>
                スポット検索
              </button>
            </div>

            {currentLocationMessage && (
              <div
                className={
                  currentLocationPermissionDenied
                    ? "map-current-location-status permission-denied"
                    : "map-current-location-status"
                }
                role="status"
              >
                <span>{currentLocationMessage}</span>
                {currentLocationPermissionDenied && (
                  <div className="location-notice-actions">
                    <button
                      type="button"
                      onClick={() => void openLocationSettingsFromNotice()}
                    >
                      {canOpenNativeLocationSettings()
                        ? currentLocationSettingsTarget === "system-location"
                          ? "位置情報設定"
                          : "アプリ設定"
                        : "設定方法"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void showCurrentLocation()}
                    >
                      再試行
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      onClick={closeCurrentLocationNotice}
                      aria-label="現在地権限の案内を閉じる"
                    >
                      閉じる
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* 三脚候補の状態・診断表示は地図上へ重ねない。
                ピン設定パネルを隠さないよう、画面下部の app-status へ集約する。 */}

            {mapDisplayMode === "2d" && mapMeasuring && (
              <div className="map-tripod-candidate-status complete" role="status" aria-live="polite">
                {mapMeasureDistanceMeters === null
                  ? "地図を2回タップして距離を計測してください"
                  : mapMeasureDistanceMeters >= 1000
                    ? `距離 ${(mapMeasureDistanceMeters / 1000).toFixed(2)}km（もう一度タップでやり直し）`
                    : `距離 ${Math.round(mapMeasureDistanceMeters)}m（もう一度タップでやり直し）`}
              </div>
            )}

            <div className="map-right-actions">
              <button
                type="button"
                className="map-display-mode-toggle"
                aria-label={mapDisplayMode === "2d" ? "3D地図へ切り替え" : "2D地図へ切り替え"}
                onClick={() => {
                  stopAllEditModes();
                  setMapTool("none");
                  toggleMapDisplayMode();
                }}
              >
                <span>{mapDisplayMode === "2d" ? "3D" : "2D"}</span>
                <small>切替</small>
              </button>
              {mapDisplayMode === "2d" && (
                <button
                  type="button"
                  data-tutorial-id="map-measure"
                  className={mapMeasuring ? "active" : ""}
                  aria-pressed={mapMeasuring}
                  onClick={toggleMapMeasurement}
                >
                  <span>📏</span><small>計測</small>
                </button>
              )}
              <button
                type="button"
                onClick={showCurrentLocation}
                disabled={currentLocationPending}
                aria-busy={currentLocationPending}
              >
                <span>{currentLocationPending ? "⌛" : "◉"}</span>
                <small>{currentLocationPending ? "取得中" : "現在地"}</small>
              </button>
              <button type="button" onClick={showSubjectOnMap}><span>⌖</span><small>被写体</small></button>
              <button type="button" onClick={showTripodOnMap}><span>●</span><small>三脚</small></button>
              <button type="button" data-tutorial-id="map-fullscreen" onClick={openMapFullscreen}><span>⛶</span><small>全画面</small></button>
            </div>

            <button
              type="button"
              className="fullscreen-exit-button map-fullscreen-exit"
              onClick={() => void exitElementFullscreen()}
            >
              <span aria-hidden="true">✕</span>
              全画面を終了
            </button>

            {mapTool === "pin" && !foregroundPlacementActive && (
              <div className="map-pin-drawer" ref={pinDrawerRef}>
                <div className="map-drawer-heading">
                  <strong>ピン設定</strong>
                  <button
                    type="button"
                    onClick={() => {
                      stopAllEditModes();
                      setMapTool("none");
                    }}
                    aria-label="閉じる"
                  >
                    ×
                  </button>
                </div>
                <PinControls
                  subjectActive={subjectPlacementActive}
                  tripodActive={tripodPlacementActive}
                  onSubjectToggle={toggleSubjectPlacement}
                  onOpenSubjectInGoogleMaps={openSubjectInGoogleMaps}
                  subjectAvailable={Boolean(subjectPoint)}
                  onTripodToggle={toggleTripodPlacement}
                  onOpenTripodInGoogleMaps={openTripodInGoogleMaps}
                  tripodAvailable={Boolean(tripodPoint)}
                  onPlaceTripodCandidate={placeTripodAtDisplayedCandidate}
                  tripodCandidateAvailable={displayedTripodCandidates.length > 0}
                />
                <ForegroundObjectControls
                  object={foregroundObject}
                  heightCm={plannedForegroundHeightCm}
                  active={foregroundPlacementActive}
                  disabled={!subjectPoint || !tripodPoint}
                  onToggle={toggleForegroundPlacement}
                  onPlaceAtSubject={placePersonAtSubjectPoint}
                  subjectAvailable={Boolean(subjectPoint)}
                  onHeight={updateForegroundHeight}
                  onDelete={deleteForegroundObject}
                />
              </div>
            )}

            {foregroundPlacementActive && (
              <button
                type="button"
                className="foreground-placement-cancel"
                onClick={stopPlacementMode}
              >
                × 配置を中止
              </button>
            )}

            {mapTool === "metrics" && <MetricsPanel metrics={metrics} />}
        </div>
        <a
          className="gsi-map-attribution"
          href="https://maps.gsi.go.jp/development/ichiran.html"
          target="_blank"
          rel="noreferrer"
        >
          国土地理院 標高タイル
        </a>
        {/* Native element fullscreen only renders descendants of the fullscreen
            element. Keep the complete spot-search flow inside the map section so
            it remains visible and interactive in both native and iOS fallback
            fullscreen modes. Fixed positioning preserves the normal-screen UI. */}
        <SpotSearchScreen
          open={spotSearchOpen}
          onBack={() => setSpotSearchOpen(false)}
          onLocatePin={locatePinFromSpotScreen}
          searchCenter={mapCenter}
          currentSubject={currentSubjectPoint()}
          history={subjectHistory}
          currentSubjectIsSaved={Boolean(subjectPoint) && downloadedSpotData.some((item) => item.subjectId === idFor(subjectPoint!))}
          onSelectStoredSubject={applyStoredSubject}
          onSelectDownloadedSpotData={(record) => void applyDownloadedSpotData(record)}
          onToggleCurrentSaved={toggleCurrentSubjectSaved}
          onRenameDownloadedSpotData={(subjectId, label) => setDownloadedSpotData(renameDownloadedSpotData(subjectId, label))}
          justSavedDownloadId={justSavedDownload}
          downloadedSpotData={downloadedSpotData}
          downloadedSpotStorageSummary={downloadedSpotStorageSummary}
          onDeleteDownloadedSpotData={(record) => void handleDeleteBearingProfileData(record.subjectId)}
          onDeleteDownloadedSpotDataBulk={(records) => void handleDeleteDownloadedSpotDataBulk(records)}
          onRefreshDownloadedSpotData={(record) => void refreshDownloadedSpotData(record)}
        />
        <BearingProfileDownloadDialog
          state={bearingProfileDialog}
          onConfirm={() => void confirmBearingProfileDownload()}
          onDecline={declineBearingProfileDownload}
          onCancelDownload={cancelBearingProfileDownload}
        />
      </section>

      <div className="app-status" aria-live="polite">
        <span>{status}</span>
        {dynamicSpotUi && (
          <span
            className={`dynamic-spot-status ${dynamicSpotUi.phase}`}
            title={`${dynamicSpotUi.spot.name}：${dynamicSpotUi.message}`}
          >
            <strong>{dynamicSpotStatusText}</strong>
            <span>
              {dynamicSpotCompletedBearings}/{dynamicSpotUi.spot.bearingCount}
            </span>
          </span>
        )}
        {tripodCandidateCalculationStatus !== "idle" && (
          <button
            type="button"
            className={`app-status-tripod ${tripodCandidateCalculationStatus} ${
              displayedTripodCandidates.length > 0 ? "tappable" : ""
            }`}
            disabled={displayedTripodCandidates.length === 0}
            onClick={
              displayedTripodCandidates.length > 0 ? placeTripodAtDisplayedCandidate : undefined
            }
          >
            {tripodCandidateCalculationStatus === "calculating"
              ? "三脚候補を精密計算中…"
              : tripodCandidateCalculationStatus === "paused"
                ? "方位データのダウンロード中は一時停止（完了後に自動再開）"
                : tripodCandidateCalculationStatus === "complete"
                ? "確定した三脚候補"
                : tripodCandidateCalculationStatus === "no-solution"
                  ? (displayedTripodCandidates.length > 0
                      ? "確定解なし（概算候補を表示）"
                      : "現在の条件では確定できる三脚候補がありません")
                  : (displayedTripodCandidates.length > 0
                      ? "精密計算に失敗（概算候補を表示）"
                      : "三脚候補の計算に失敗しました")}
          </button>
        )}
        {tripodProgressSnapshot && (
          <span className="app-status-tripod-progress">
            計算中… 経過{tripodProgressSnapshot.elapsedSeconds}秒・通信{tripodProgressSnapshot.roundTripCount}回
            {tripodProgressSnapshot.secondsSinceLastRoundTrip !== null
              ? `・最後の通信から${tripodProgressSnapshot.secondsSinceLastRoundTrip}秒経過`
              : "・まだ通信していません"}
            {tripodProgressSnapshot.secondsSinceLastRoundTrip !== null &&
              tripodProgressSnapshot.secondsSinceLastRoundTrip >= 30
                ? "・⚠ 30秒以上通信が発生していません"
                : ""}
          </span>
        )}
        {tripodCandidateCalculationStatus !== "idle" &&
          tripodCandidateCalculationStatus !== "calculating" && (
            <span className="app-status-tripod-actions">
              <button type="button" onClick={handleCopyTripodDiagnostics}>
                {tripodDiagnosticsCopyState === "copied"
                  ? "診断情報をコピーしました"
                  : tripodDiagnosticsCopyState === "failed"
                    ? "コピーできませんでした"
                    : "この検索の診断情報をコピー"}
              </button>
              <button type="button" onClick={handleResetTripodSeedCache}>
                {tripodSeedResetState === "done"
                  ? "三脚候補の記憶をリセットしました"
                  : tripodSeedResetState === "failed"
                    ? "リセットできませんでした"
                    : "三脚候補の記憶をリセット"}
              </button>
            </span>
          )}
      </div>

      {userNotice && (
        <UserNotice
          key={userNotice.id}
          tone={userNotice.tone}
          message={userNotice.message}
          actionLabel={userNotice.actionLabel}
          diagnosticDetail={userNotice.diagnosticDetail}
          prominent={userNotice.prominent}
          onAction={userNotice.onAction
            ? () => {
                userNotice.onAction?.();
                setUserNotice(null);
              }
            : undefined}
          onDismiss={() => setUserNotice(null)}
        />
      )}

      {highestPrecisionProgress && (
        <div
          className="highest-precision-progress"
          role="dialog"
          aria-modal="true"
          aria-label="三脚位置をGoogleタイルモードで計算中"
        >
          <strong>三脚位置をGoogleタイルモードで計算中</strong>
          <span>{highestPrecisionProgress.message}</span>
          <progress max={100} value={highestPrecisionProgress.percent} />
          <small>{highestPrecisionProgress.percent}%</small>
          {highestPrecisionProgress.estimatedRemainingSeconds != null && (
            <small>
              残り予想 {formatEstimatedRemainingTime(
                highestPrecisionProgress.estimatedRemainingSeconds
              )}
            </small>
          )}
        </div>
      )}

      {tripodCandidateSelectionOpen && (
        <div
          className="tripod-candidate-selection-backdrop"
          role="presentation"
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) {
              setTripodCandidateSelectionOpen(false);
            }
          }}
        >
          <section
            className="tripod-candidate-selection-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="三脚候補点の天体を選択"
          >
            <h2>三脚候補点を選択</h2>
            <p>三脚ピンを置く天体の候補点を選択してください。</p>
            <div className="tripod-candidate-selection-list">
              {displayedTripodCandidates.map((candidate) => (
                <button
                  key={`${candidate.id}-${candidate.intersectionIndex ?? 1}-${candidate.distanceMeters.toFixed(1)}`}
                  type="button"
                  onClick={() => selectTripodCandidate(candidate)}
                >
                  <strong>
                    {candidate.label}
                    {candidate.intersectionCount && candidate.intersectionCount > 1
                      ? ` 候補${candidate.intersectionIndex}/${candidate.intersectionCount}`
                      : ""}
                  </strong>
                  <small>
                    被写体まで約{Math.round(candidate.distanceMeters)}m
                    {candidate.solutionType === "preliminary" ? "（地形未確認の概算）" : ""}
                  </small>
                </button>
              ))}
            </div>
            <button
              type="button"
              className="tripod-candidate-selection-cancel"
              onClick={() => setTripodCandidateSelectionOpen(false)}
            >
              キャンセル
            </button>
          </section>
        </div>
      )}

      {celestialTransitSearchOpen && (
        <Suspense fallback={null}>
          <CelestialTransitSearchDialog
            open={celestialTransitSearchOpen}
            currentDate={selectedDate}
            timeZone={timeZone}
            tripod={arSearchTripod ?? tripodPoint}
            subject={subjectPoint}
            visibility={celestialVisibility}
            precisionSettings={precisionSettings}
            cameraSettings={arSearchCameraSettings ?? cameraSettings}
            previewAspectRatio={arSearchAspectRatio ?? previewAspectRatio}
            viewCorrection={previewViewCorrection}
            onClose={() => {
              setCelestialTransitSearchOpen(false);
              setArSearchTripod(null);
              setArSearchCameraSettings(null);
              setArSearchAspectRatio(null);
            }}
            onSelect={(result, refractionWeather) => {
              const localized = zonedDateTimeLocalFromDate(result.date, timeZone);
              setPreviewRefractionWeather(
                precisionSettings.accuracyMode === "highest" &&
                refractionWeather?.effectiveMode === "weather"
                  ? refractionWeather
                  : undefined
              );
              dateTimeLocalRef.current = localized;
              setDateTimeLocal(localized);
            }}
          />
        </Suspense>
      )}
      {savedPlansOpen && (
        <Suspense fallback={null}>
          <ProjectsScreen
            open={savedPlansOpen}
            projects={projects}
            onBack={() => setSavedPlansOpen(false)}
            onLoad={loadPlannerProject}
            onUpdate={updatePlannerProject}
            onDelete={removePlannerProject}
            onShare={shareProject}
            onImport={importShareLinkOrCode}
            onOpenQrScan={() => setQrScanOpen(true)}
          />
        </Suspense>
      )}
      <ProjectShareQrDialog
        open={qrShareUrl !== null}
        url={qrShareUrl}
        projectName={qrShareProjectName}
        onClose={closeQrShareDialog}
        onShareLink={() => qrShareUrl && void shareUrlViaSystemOrClipboard(qrShareUrl)}
      />
      <ProjectQrScanDialog
        open={qrScanOpen}
        onClose={() => setQrScanOpen(false)}
        onScanned={handleQrScanned}
      />
      {calendarOpen && (
        <Suspense fallback={null}>
          <CalendarScreen
            open={calendarOpen}
            projects={projects}
            onBack={() => setCalendarOpen(false)}
            onLoad={loadPlannerProject}
          />
        </Suspense>
      )}
      {moonAgeCalendarOpen && (
        <Suspense fallback={null}>
          <MoonAgeCalendarScreen
            open={moonAgeCalendarOpen}
            timeZone={timeZone}
            initialDate={selectedDate}
            moonriseInput={moonCalendarMoonriseInput}
            onBack={() => setMoonAgeCalendarOpen(false)}
            onJumpToDate={handleMoonCalendarJump}
          />
        </Suspense>
      )}
      <ProjectSaveDialog
        open={projectSaveOpen}
        onCancel={() => {
          setProjectSaveOpen(false);
          setProjectSaveTripodOverride(null);
        }}
        onSave={commitProjectSave}
      />
      <SharedProjectImportDialog
        open={sharedImportPayload !== null}
        payload={sharedImportPayload}
        importing={sharedImportBusy}
        errorMessage={sharedImportError}
        onCancel={cancelSharedImport}
        onImport={() => void confirmSharedImport()}
      />
      <PlacementConfirmDialog
        open={pendingPlacement !== null}
        kind={pendingPlacement?.kind ?? null}
        heightOffsetMeters={pendingPlacementOffsetMeters}
        onHeightOffsetChange={setPendingPlacementOffsetMeters}
        busy={pendingPlacementBusy}
        errorMessage={pendingPlacementError}
        onConfirm={() => void confirmPendingPlacement()}
        onCancel={cancelPendingPlacement}
      />
      <CesiumIonConsentDialog
        open={cesiumIonConsentOpen}
        onConfirm={handleConfirmCesiumIonConsent}
        onCancel={() => setCesiumIonConsentOpen(false)}
      />
      {pendingPreliminaryCandidate && (
        <>
          <div
            className="user-notice-backdrop"
            onClick={() => setPendingPreliminaryCandidate(null)}
          />
          <aside className="user-notice warning prominent" role="alertdialog" aria-live="assertive">
            <span>
              まだ計算中の、概算の場所です。地形（建物・崖など）を確認しきれていないため、実際の位置とズレる可能性があります。ここに三脚を設置しますか？（計算は裏側で続き、正確な位置が分かり次第、自動的に更新されます）
            </span>
            <div className="user-notice-actions">
              <button
                type="button"
                onClick={() => {
                  const candidate = pendingPreliminaryCandidate;
                  setPendingPreliminaryCandidate(null);
                  placeTripodAtCandidateConfirmed(candidate);
                }}
              >
                概算のまま設置する
              </button>
              <button type="button" onClick={() => setPendingPreliminaryCandidate(null)}>
                やめる
              </button>
            </div>
          </aside>
        </>
      )}
    </main>
  );
}

export default App;
