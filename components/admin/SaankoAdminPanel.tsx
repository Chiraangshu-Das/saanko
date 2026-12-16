"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  CloudUpload,
  Eye,
  ImagePlus,
  LoaderCircle,
  LogOut,
  Plus,
  Pencil,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  ADMIN_SIZES,
  type AdminAvailability,
  type AdminCatalogueResponse,
  type AdminDiscountType,
  type AdminProductRecord,
  type AdminProductSizeGroup,
  type AdminSize,
  type AdminSizeChartRecord,
  type AdminSizeGroup,
} from "@/lib/admin-types";
import "./admin.css";

type DraftImage = { id: string; url?: string; file?: File; preview: string };
type DraftVariant = {
  clientKey: string;
  variantId?: string;
  publicVariantId?: string;
  color: string;
  colorHex: string;
  badges: string[];
  availability: AdminAvailability;
  images: DraftImage[];
};
type DraftSizeGroup = AdminSizeGroup & { variantKeys: string[] };
type DraftProduct = {
  productId: string | null;
  publicSlug: string;
  title: string;
  description: string;
  tagsText: string;
  category: string;
  subcategory: string;
  highlightsText: string;
  styleText: string;
  aboutText: string;
  sizeChartRef: string;
  variants: DraftVariant[];
  sizeGroups: DraftSizeGroup[];
};
type DraftChart = {
  clientKey: string;
  sizeChartId?: string;
  originalChartName?: string;
  chartName: string;
  measurements: { measurement: string; unit: string; values: Partial<Record<AdminSize, string>> }[];
};
type PendingUpdate = { id: string; mode: "create" | "edit"; product: DraftProduct };
type ApiError = { error?: string; message?: string };

type PersistedAdminState = {
  updates: PendingUpdate[];
  newCharts: DraftChart[];
  editedCharts?: DraftChart[];
  draft: DraftProduct | null;
  editingUpdateId: string | null;
  chartDraft: DraftChart | null;
  chartModalOpen: boolean;
  chartPreview: AdminSizeChartRecord | DraftChart | null;
  badgeInputs: Record<string, string>;
  catalogueSearch: string;
};

const ADMIN_DRAFT_DB = "saanko-admin-drafts";
const ADMIN_DRAFT_STORE = "state";
const ADMIN_DRAFT_KEY = "current";

function openAdminDraftDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("This browser does not support local draft storage."));
      return;
    }
    const request = indexedDB.open(ADMIN_DRAFT_DB, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(ADMIN_DRAFT_STORE)) {
        database.createObjectStore(ADMIN_DRAFT_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open local draft storage."));
    request.onblocked = () => reject(new Error("Local draft storage is blocked by another browser tab."));
  });
}

async function readPersistedAdminState(): Promise<PersistedAdminState | null> {
  const database = await openAdminDraftDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(ADMIN_DRAFT_STORE, "readonly");
      const request = transaction.objectStore(ADMIN_DRAFT_STORE).get(ADMIN_DRAFT_KEY);
      request.onsuccess = () => resolve((request.result as PersistedAdminState | undefined) ?? null);
      request.onerror = () => reject(request.error ?? new Error("Could not restore saved admin drafts."));
    });
  } finally {
    database.close();
  }
}

async function writePersistedAdminState(state: PersistedAdminState): Promise<void> {
  const database = await openAdminDraftDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(ADMIN_DRAFT_STORE, "readwrite");
      transaction.objectStore(ADMIN_DRAFT_STORE).put(state, ADMIN_DRAFT_KEY);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not save admin drafts."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Saving admin drafts was interrupted."));
    });
  } finally {
    database.close();
  }
}

function restoreImagePreviews(product: DraftProduct | null): DraftProduct | null {
  if (!product) return null;
  const legacyProduct = product as Omit<DraftProduct, "variants" | "sizeGroups"> & {
    sizeGroups?: DraftSizeGroup[];
    variants: (DraftVariant & { sizeGroups?: AdminSizeGroup[] })[];
  };
  const variants = legacyProduct.variants.map((variant) => ({
    ...variant,
    images: variant.images.map((image) => ({
      ...image,
      preview: image.file ? URL.createObjectURL(image.file) : image.url ?? image.preview,
    })),
  }));
  const migratedGroups = legacyProduct.sizeGroups?.length
    ? legacyProduct.sizeGroups
    : legacyProduct.variants.flatMap((variant) => (variant.sizeGroups ?? []).map((group) => ({
        ...group,
        sizes: [...group.sizes],
        variantKeys: [variant.clientKey],
      })));
  return {
    ...legacyProduct,
    category: ["family", "family edit", "the family edit"].includes(legacyProduct.category.trim().toLowerCase()) ? "The Family Edit" : legacyProduct.category,
    variants: variants.map(({ sizeGroups: _legacyGroups, ...variant }) => variant),
    sizeGroups: migratedGroups?.length
      ? migratedGroups
      : [emptySizeGroup(variants[0] ? [variants[0].clientKey] : [])],
  };
}

function restorePendingUpdatePreviews(updates: PendingUpdate[]): PendingUpdate[] {
  return updates.map((update) => ({
    ...update,
    product: restoreImagePreviews(update.product)!,
  }));
}

const emptySizeGroup = (variantKeys: string[] = []): DraftSizeGroup => ({
  sizes: [...ADMIN_SIZES],
  price: 0,
  discountType: "None",
  discountValue: null,
  stockQuantity: null,
  variantKeys,
});

const CATEGORY_SUBCATEGORIES: Record<string, string[]> = {
  Men: ["Kurtas", "Shirts"],
  Women: ["Dresses & Coord Sets", "Sarees"],
  Kids: ["Boys", "Girls"],
  "The Family Edit": ["Couple Sets", "Family Sets"],
};

function makeVariant(): DraftVariant {
  return {
    clientKey: `variant-${crypto.randomUUID()}`,
    color: "",
    colorHex: "",
    badges: [],
    availability: "Available",
    images: [],
  };
}

function makeProduct(): DraftProduct {
  const firstVariant = makeVariant();
  return {
    productId: null,
    publicSlug: "",
    title: "",
    description: "",
    tagsText: "",
    category: "",
    subcategory: "",
    highlightsText: "",
    styleText: "",
    aboutText: "",
    sizeChartRef: "",
    variants: [firstVariant],
    sizeGroups: [emptySizeGroup([firstVariant.clientKey])],
  };
}

function fromProduct(product: AdminProductRecord): DraftProduct {
  const variants: DraftVariant[] = product.variants.map((variant) => ({
    clientKey: `variant-${variant.variantId}`,
    variantId: variant.variantId,
    publicVariantId: variant.publicVariantId,
    color: variant.color,
    colorHex: variant.colorHex,
    badges: [...variant.badges],
    availability: variant.availability,
    images: variant.images.map((url) => ({ id: `image-${crypto.randomUUID()}`, url, preview: url })),
  }));
  const keyByVariantId = new Map(variants.map((variant) => [variant.variantId!, variant.clientKey]));
  const serverGroups = (product as AdminProductRecord & { sizeGroups?: AdminProductSizeGroup[] }).sizeGroups;
  const sizeGroups: DraftSizeGroup[] = serverGroups?.length
    ? serverGroups.map((group) => ({
        sizes: [...group.sizes],
        price: group.price,
        discountType: group.discountType,
        discountValue: group.discountValue,
        stockQuantity: group.stockQuantity,
        variantKeys: group.variantIds.map((id) => keyByVariantId.get(id)).filter((key): key is string => Boolean(key)),
      }))
    : product.variants.flatMap((variant) => variant.sizeGroups.map((group) => ({
        ...group,
        sizes: [...group.sizes],
        variantKeys: [`variant-${variant.variantId}`],
      })));
  return {
    productId: product.productId,
    publicSlug: product.publicSlug,
    title: product.title,
    description: product.description,
    tagsText: product.tags.join(", "),
    category: ["family", "family edit", "the family edit"].includes(product.category.trim().toLowerCase()) ? "The Family Edit" : product.category,
    subcategory: product.subcategory,
    highlightsText: product.topHighlights.map((item) => `${item.key}: ${item.value}`).join("\n"),
    styleText: product.style.map((item) => `${item.key}: ${item.value}`).join("\n"),
    aboutText: product.about.join("\n"),
    sizeChartRef: product.sizeChartId ?? "",
    variants,
    sizeGroups: sizeGroups.length ? sizeGroups : [emptySizeGroup(variants[0] ? [variants[0].clientKey] : [])],
  };
}

function formatSizes(sizes: AdminSize[]): string {
  return sizes.length === ADMIN_SIZES.length ? "All sizes" : sizes.join(", ");
}

function totalVariants(product: AdminProductRecord): number {
  return product.variants.length;
}

async function compressImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml" || file.size < 280 * 1024) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.84));
    if (!blob || blob.size >= file.size) return file;
    const name = file.name.replace(/\.[^.]+$/, "") + ".webp";
    return new File([blob], name, { type: "image/webp", lastModified: Date.now() });
  } catch {
    return file;
  }
}

async function readApiError(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as ApiError;
    return data.error || data.message || `Request failed (${response.status}).`;
  } catch {
    return `Request failed (${response.status}).`;
  }
}

function createNewChart(): DraftChart {
  return {
    clientKey: `chart-${crypto.randomUUID()}`,
    chartName: "",
    measurements: [{ measurement: "", unit: "Inches", values: {} }],
  };
}

export default function SaankoAdminPanel() {
  const [authenticated, setAuthenticated] = useState(false);
  const [role, setRole] = useState<"owner" | "client" | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [catalogue, setCatalogue] = useState<AdminCatalogueResponse | null>(null);
  const [updates, setUpdates] = useState<PendingUpdate[]>([]);
  const [newCharts, setNewCharts] = useState<DraftChart[]>([]);
  const [editedCharts, setEditedCharts] = useState<DraftChart[]>([]);
  const [draft, setDraft] = useState<DraftProduct | null>(null);
  const [editingUpdateId, setEditingUpdateId] = useState<string | null>(null);
  const [editorMessage, setEditorMessage] = useState("");
  const [catalogueSearch, setCatalogueSearch] = useState("");
  const [loadingCatalogue, setLoadingCatalogue] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [deletingProductId, setDeletingProductId] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState("");
  const [globalError, setGlobalError] = useState("");
  const [chartModalOpen, setChartModalOpen] = useState(false);
  const [chartDraft, setChartDraft] = useState<DraftChart | null>(null);
  const [chartPreview, setChartPreview] = useState<AdminSizeChartRecord | DraftChart | null>(null);
  const [badgeInputs, setBadgeInputs] = useState<Record<string, string>>({});
  const [dragImage, setDragImage] = useState<{ variantKey: string; index: number } | null>(null);
  const [draftPersistenceReady, setDraftPersistenceReady] = useState(false);

  const loadCatalogue = useCallback(async () => {
    setLoadingCatalogue(true);
    setGlobalError("");
    try {
      const response = await fetch("/api/admin/catalogue", { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) throw new Error(await readApiError(response));
      setCatalogue((await response.json()) as AdminCatalogueResponse);
    } catch (error) {
      setGlobalError(error instanceof Error ? error.message : "Could not load the catalogue.");
    } finally {
      setLoadingCatalogue(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/session", { credentials: "same-origin", cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as { authenticated?: boolean; role?: "owner" | "client" };
      })
      .then((session) => {
        if (cancelled) return;
        if (session?.authenticated) {
          setAuthenticated(true);
          setRole(session.role ?? "client");
        }
      })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setCheckingSession(false); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (authenticated) void loadCatalogue();
  }, [authenticated, loadCatalogue]);

  useEffect(() => {
    if (!authenticated) {
      setDraftPersistenceReady(false);
      return;
    }

    let cancelled = false;
    setDraftPersistenceReady(false);

    void readPersistedAdminState()
      .then((saved) => {
        if (cancelled || !saved) return;
        setUpdates(restorePendingUpdatePreviews(saved.updates ?? []));
        setNewCharts(saved.newCharts ?? []);
        setEditedCharts(saved.editedCharts ?? []);
        setDraft(restoreImagePreviews(saved.draft ?? null));
        setEditingUpdateId(saved.editingUpdateId ?? null);
        setChartDraft(saved.chartDraft ?? null);
        setChartModalOpen(Boolean(saved.chartModalOpen));
        setChartPreview(saved.chartPreview ?? null);
        setBadgeInputs(saved.badgeInputs ?? {});
        setCatalogueSearch(saved.catalogueSearch ?? "");
      })
      .catch((error) => {
        if (!cancelled) {
          setGlobalError(error instanceof Error
            ? `Saved drafts could not be restored: ${error.message}`
            : "Saved drafts could not be restored.");
        }
      })
      .finally(() => {
        if (!cancelled) setDraftPersistenceReady(true);
      });

    return () => {
      cancelled = true;
    };
  }, [authenticated]);

  useEffect(() => {
    if (!authenticated || !draftPersistenceReady) return;

    const savedState: PersistedAdminState = {
      updates,
      newCharts,
      editedCharts,
      draft,
      editingUpdateId,
      chartDraft,
      chartModalOpen,
      chartPreview,
      badgeInputs,
      catalogueSearch,
    };

    const timeout = window.setTimeout(() => {
      void writePersistedAdminState(savedState).catch((error) => {
        setGlobalError(error instanceof Error
          ? `Draft auto-save failed: ${error.message}`
          : "Draft auto-save failed.");
      });
    }, 250);

    return () => window.clearTimeout(timeout);
  }, [
    authenticated,
    draftPersistenceReady,
    updates,
    newCharts,
    editedCharts,
    draft,
    editingUpdateId,
    chartDraft,
    chartModalOpen,
    chartPreview,
    badgeInputs,
    catalogueSearch,
  ]);

  const queuedProductIds = useMemo(() => new Set(updates.map((item) => item.product.productId).filter(Boolean)), [updates]);
  const filteredProducts = useMemo(() => {
    const search = catalogueSearch.trim().toLowerCase();
    if (!catalogue?.products) return [];
    if (!search) return catalogue.products;
    return catalogue.products.filter((product) => {
      const values = [product.title, product.category, product.subcategory, product.description, product.tags.join(" "), product.variants.map((variant) => variant.color).join(" "), product.variants.flatMap((variant) => variant.badges).join(" ")];
      return values.join(" ").toLowerCase().includes(search);
    });
  }, [catalogue, catalogueSearch]);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoginError("");
    try {
      const response = await fetch("/api/admin/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (!response.ok) throw new Error(await readApiError(response));
      const result = (await response.json()) as { role?: "owner" | "client" };
      setRole(result.role ?? "client");
      setAuthenticated(true);
      setPassword("");
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : "Login failed.");
    }
  }

  async function handleLogout() {
    await fetch("/api/admin/logout", { method: "POST", credentials: "same-origin" }).catch(() => undefined);
    setAuthenticated(false);
    setRole(null);
    setCatalogue(null);
    setUpdates([]);
    setDraft(null);
  }

  function openNewProduct() {
    setDraft(makeProduct());
    setEditingUpdateId(null);
    setEditorMessage("");
    setSuccessMessage("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openCatalogueProduct(product: AdminProductRecord) {
    const queued = updates.find((item) => item.product.productId === product.productId);
    if (queued) {
      setDraft(queued.product);
      setEditingUpdateId(queued.id);
    } else {
      setDraft(fromProduct(product));
      setEditingUpdateId(null);
    }
    setEditorMessage("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openQueuedUpdate(update: PendingUpdate) {
    setDraft(update.product);
    setEditingUpdateId(update.id);
    setEditorMessage("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function commitUpdates(nextUpdates: PendingUpdate[]) {
    setUpdates(nextUpdates);
    const usedChartRefs = new Set(nextUpdates.map((item) => item.product.sizeChartRef).filter(Boolean));
    setNewCharts((current) => current.filter((chart) => usedChartRefs.has(chart.clientKey)));
    setEditedCharts((current) => current.filter((chart) => usedChartRefs.has(chart.sizeChartId ?? "")));
  }

  function removeQueuedUpdate(updateId: string) {
    if (!window.confirm("Remove this staged update? The live catalogue will not be changed.")) return;
    commitUpdates(updates.filter((item) => item.id !== updateId));
    if (editingUpdateId === updateId) {
      setDraft(null);
      setEditingUpdateId(null);
      setEditorMessage("");
    }
  }

  function cancelEditor() {
    setDraft(null);
    setEditingUpdateId(null);
    setEditorMessage("");
    setBadgeInputs({});
    const usedChartRefs = new Set(updates.map((item) => item.product.sizeChartRef).filter(Boolean));
    setNewCharts((current) => current.filter((chart) => usedChartRefs.has(chart.clientKey)));
    setEditedCharts((current) => current.filter((chart) => usedChartRefs.has(chart.sizeChartId ?? "")));
  }

  function updateDraft<K extends keyof DraftProduct>(key: K, value: DraftProduct[K]) {
    setDraft((current) => current ? { ...current, [key]: value } : current);
  }

  function updateVariant(variantKey: string, updater: (variant: DraftVariant) => DraftVariant) {
    setDraft((current) => current ? {
      ...current,
      variants: current.variants.map((variant) => variant.clientKey === variantKey ? updater(variant) : variant),
    } : current);
  }

  function addVariant() {
    setDraft((current) => current ? { ...current, variants: [...current.variants, makeVariant()] } : current);
  }

  function deleteVariant(variantKey: string) {
    setDraft((current) => current ? {
      ...current,
      variants: current.variants.filter((variant) => variant.clientKey !== variantKey),
      sizeGroups: current.sizeGroups.map((group) => ({ ...group, variantKeys: group.variantKeys.filter((key) => key !== variantKey) })),
    } : current);
  }

  function addSizeGroup() {
    setDraft((current) => current ? {
      ...current,
      sizeGroups: [...current.sizeGroups, emptySizeGroup(current.variants.map((variant) => variant.clientKey))],
    } : current);
  }

  function updateSizeGroup(groupIndex: number, updater: (group: DraftSizeGroup) => DraftSizeGroup) {
    setDraft((current) => current ? {
      ...current,
      sizeGroups: current.sizeGroups.map((group, index) => index === groupIndex ? updater(group) : group),
    } : current);
  }

  function toggleSize(groupIndex: number, size: AdminSize) {
    updateSizeGroup(groupIndex, (group) => {
      const next = group.sizes.includes(size) ? group.sizes.filter((item) => item !== size) : [...group.sizes, size];
      return { ...group, sizes: ADMIN_SIZES.filter((item) => next.includes(item)) };
    });
  }

  function toggleAllSizes(groupIndex: number) {
    updateSizeGroup(groupIndex, (group) => ({ ...group, sizes: group.sizes.length === ADMIN_SIZES.length ? [] : [...ADMIN_SIZES] }));
  }

  function toggleVariantForSizeGroup(groupIndex: number, variantKey: string) {
    updateSizeGroup(groupIndex, (group) => ({
      ...group,
      variantKeys: group.variantKeys.includes(variantKey)
        ? group.variantKeys.filter((key) => key !== variantKey)
        : [...group.variantKeys, variantKey],
    }));
  }

  function addBadge(variantKey: string) {
    const value = (badgeInputs[variantKey] ?? "").trim().replace(/,$/, "");
    if (!value) return;
    updateVariant(variantKey, (variant) => ({ ...variant, badges: variant.badges.includes(value) ? variant.badges : [...variant.badges, value] }));
    setBadgeInputs((current) => ({ ...current, [variantKey]: "" }));
  }

  async function addImages(variantKey: string, files: FileList | null) {
    if (!files?.length) return;
    const prepared: DraftImage[] = [];
    for (const file of Array.from(files)) {
      const optimized = await compressImage(file);
      prepared.push({ id: `image-${crypto.randomUUID()}`, file: optimized, preview: URL.createObjectURL(optimized) });
    }
    updateVariant(variantKey, (variant) => ({ ...variant, images: [...variant.images, ...prepared] }));
  }

  function removeImage(variantKey: string, imageId: string) {
    updateVariant(variantKey, (variant) => {
      const removed = variant.images.find((image) => image.id === imageId);
      if (removed?.file) URL.revokeObjectURL(removed.preview);
      return { ...variant, images: variant.images.filter((image) => image.id !== imageId) };
    });
  }

  function moveImage(variantKey: string, from: number, to: number) {
    updateVariant(variantKey, (variant) => {
      if (to < 0 || to >= variant.images.length || from === to) return variant;
      const images = [...variant.images];
      const [moved] = images.splice(from, 1);
      images.splice(to, 0, moved);
      return { ...variant, images };
    });
  }


  function stageProduct() {
    if (!draft) return;
    const title = draft.title.trim();
    if (!title) return setEditorMessage("Enter a product title.");
    if (!draft.category) return setEditorMessage("Choose a category from the existing catalogue options.");
    if (!draft.subcategory) return setEditorMessage("Choose a subcategory from the existing catalogue options.");
    if (!draft.variants.length) return setEditorMessage("Add at least one variant.");
    for (const [index, variant] of draft.variants.entries()) {
      if (!variant.color.trim()) return setEditorMessage(`Enter a colour name for Variant ${index + 1}.`);
    }
    if (!draft.sizeGroups.length) return setEditorMessage("Add at least one VariantSizes pricing row.");
    for (const [index, group] of draft.sizeGroups.entries()) {
      if (!group.variantKeys.length) return setEditorMessage(`Select at least one variant for VariantSizes row ${index + 1}.`);
      if (!group.sizes.length) return setEditorMessage(`Select one or more sizes for VariantSizes row ${index + 1}.`);
      if (!Number.isFinite(Number(group.price)) || Number(group.price) <= 0) return setEditorMessage(`Enter a valid price for VariantSizes row ${index + 1}.`);
    }
    const mode: "create" | "edit" = draft.productId ? "edit" : "create";
    const id = editingUpdateId ?? `update-${crypto.randomUUID()}`;
    const item: PendingUpdate = { id, mode, product: draft };
    const existingIndex = updates.findIndex((update) => update.id === id || (draft.productId && update.product.productId === draft.productId));
    const nextUpdates = existingIndex < 0
      ? [item, ...updates]
      : [{ ...item, id: updates[existingIndex].id }, ...updates.filter((_, index) => index !== existingIndex)];
    commitUpdates(nextUpdates);
    setSuccessMessage(`${draft.productId ? "Changes to" : "New product"} “${title}” added to Updates.`);
    setDraft(null);
    setEditingUpdateId(null);
    setEditorMessage("");
    setTimeout(() => setSuccessMessage(""), 4500);
  }

  function openCreateChart() {
    setChartDraft(createNewChart());
    setChartModalOpen(true);
  }

  function openEditChart() {
    const chart = selectedChart();
    if (!chart?.sizeChartId) return;
    const pendingEdit = editedCharts.find((item) => item.sizeChartId === chart.sizeChartId);
    setChartDraft({
      clientKey: pendingEdit?.clientKey ?? `chart-edit-${chart.sizeChartId}`,
      sizeChartId: chart.sizeChartId,
      originalChartName: pendingEdit?.originalChartName ?? chart.chartName,
      chartName: chart.chartName,
      measurements: chart.measurements.map((measurement) => ({
        measurement: measurement.measurement,
        unit: measurement.unit,
        values: { ...measurement.values },
      })),
    });
    setChartModalOpen(true);
  }

  function addChartMeasurement() {
    setChartDraft((current) => current ? { ...current, measurements: [...current.measurements, { measurement: "", unit: "Inches", values: {} }] } : current);
  }

  function updateChartMeasurement(index: number, key: "measurement" | "unit", value: string) {
    setChartDraft((current) => current ? ({
      ...current,
      measurements: current.measurements.map((row, rowIndex) => rowIndex === index ? { ...row, [key]: value } : row),
    }) : current);
  }

  function updateChartValue(index: number, size: AdminSize, value: string) {
    setChartDraft((current) => current ? ({
      ...current,
      measurements: current.measurements.map((row, rowIndex) => rowIndex === index ? { ...row, values: { ...row.values, [size]: value } } : row),
    }) : current);
  }

  function saveChartDraft() {
    if (!chartDraft) return;
    const chartName = chartDraft.chartName.trim();
    if (!chartName) { return setEditorMessage("Enter a size chart name."); }
    if (!chartDraft.measurements.length) { return setEditorMessage("Add at least one measurement row."); }
    if (chartDraft.measurements.some((row) => !row.measurement.trim() || !row.unit.trim())) { return setEditorMessage( "Every measurement row needs a measurement name and unit." ); }
    if (chartDraft.sizeChartId) {setEditedCharts((current) => [...current.filter((chart) => chart.sizeChartId !== chartDraft.sizeChartId), { ...chartDraft, chartName },]);
      // Keep the product linked to the chart's original ID.
      // The backend maps this ID to the new name-based ID during publishing.
      updateDraft("sizeChartRef", chartDraft.sizeChartId);
    } else {
      setNewCharts((current) => [...current.filter((chart) => chart.clientKey !== chartDraft.clientKey),{ ...chartDraft, chartName },]);
      updateDraft("sizeChartRef", chartDraft.clientKey);
    }
    setChartModalOpen(false);
    setChartDraft(null);
    setEditorMessage("");
  }

  function selectedChart() {
    if (!draft?.sizeChartRef) return null;
    const pending = newCharts.find((chart) => chart.clientKey === draft.sizeChartRef);
    if (pending) return pending;
    const edited = editedCharts.find((chart) => chart.sizeChartId === draft.sizeChartRef);
    if (edited) return edited;
    return catalogue?.sizeCharts.find((chart) => chart.sizeChartId === draft.sizeChartRef) ?? null;
  }

  async function handleDeleteProduct(productId: string) {
    const product = catalogue?.products.find((item) => item.productId === productId);
    if (!product) return;
    const confirmed = window.confirm(`Permanently delete “${product.title}” from Google Sheets and remove its unreferenced R2 images?`);
    if (!confirmed) return;
    setDeletingProductId(productId);
    setGlobalError("");
    try {
      const response = await fetch(`/api/admin/product?productId=${encodeURIComponent(productId)}`, { method: "DELETE", credentials: "same-origin" });
      if (!response.ok) throw new Error(await readApiError(response));
      const result = (await response.json()) as { cleanupWarnings?: string[] };
      commitUpdates(updates.filter((update) => update.product.productId !== productId));
      if (draft?.productId === productId) {
      setDraft(null);
      setEditingUpdateId(null);
      setEditorMessage("");
    }
      await loadCatalogue();
      setSuccessMessage("Product deleted from the catalogue.");
      if (result.cleanupWarnings?.length) setGlobalError(result.cleanupWarnings.join(" "));
      setTimeout(() => setSuccessMessage(""), 4500);
    } catch (error) {
      setGlobalError(error instanceof Error ? error.message : "Could not delete the product.");
    } finally {
      setDeletingProductId(null);
    }
  }

  async function handlePublish() {
    if (!updates.length || publishing) return;
    setPublishing(true);
    setGlobalError("");
    setSuccessMessage("");
    try {
      const form = new FormData();
      const updatesPayload = updates.map((item) => ({
        mode: item.mode,
        product: {
          productId: item.product.productId,
          publicSlug: item.product.publicSlug,
          title: item.product.title,
          description: item.product.description,
          tags: item.product.tagsText,
          category: item.product.category,
          subcategory: item.product.subcategory,
          topHighlights: item.product.highlightsText,
          style: item.product.styleText,
          about: item.product.aboutText,
          sizeChartRef: item.product.sizeChartRef || null,
          sizeGroups: item.product.sizeGroups.map((group) => ({ ...group, variantKeys: [...group.variantKeys] })),
          variants: item.product.variants.map((variant) => ({
            clientKey: variant.clientKey,
            variantId: variant.variantId ?? null,
            publicVariantId: variant.publicVariantId ?? null,
            color: variant.color,
            colorHex: variant.colorHex,
            badges: variant.badges,
            availability: variant.availability,
            images: variant.images.map((image) => {
              if (image.file) {
                form.append(`file:${image.id}`, image.file, image.file.name);
                return { uploadId: image.id };
              }
              return { url: image.url };
            }),
          })),
        },
      }));
      form.set("manifest", JSON.stringify({ updates: updatesPayload, newSizeCharts: [...newCharts, ...editedCharts] }));
      const response = await fetch("/api/admin/publish", { method: "POST", credentials: "same-origin", body: form });
      if (!response.ok) throw new Error(await readApiError(response));
      const result = (await response.json()) as { updatedProducts?: number; uploadedImages?: number; cleanupWarnings?: string[] };
      for (const update of updates) {
        for (const variant of update.product.variants) for (const image of variant.images) if (image.file) URL.revokeObjectURL(image.preview);
      }
      setUpdates([]);
      setNewCharts([]);
      setEditedCharts([]);
      setDraft(null);
      setEditingUpdateId(null);
      await loadCatalogue();
      setSuccessMessage(`${result.updatedProducts ?? updates.length} product update(s) published. ${result.uploadedImages ?? 0} image(s) uploaded to R2.`);
      if (result.cleanupWarnings?.length) setGlobalError(result.cleanupWarnings.join(" "));
      setTimeout(() => setSuccessMessage(""), 6500);
    } catch (error) {
      setGlobalError(error instanceof Error ? error.message : "Could not publish the updates. Your staged changes are still here.");
    } finally {
      setPublishing(false);
    }
  }

  if (checkingSession) {
    return <main className="sa-admin-root"><div className="sa-admin-login-card"><LoaderCircle className="sa-admin-spinner"/><p>Checking secure access…</p></div></main>;
  }

  if (!authenticated) {
    return (
      <main className="sa-admin-root sa-admin-login-screen">
        <div className="sa-admin-login-card">
          <div className="sa-admin-brand-mark">S</div>
          <span className="sa-admin-eyebrow">PRIVATE CATALOGUE MANAGEMENT</span>
          <h1>Saanko <em>Atelier</em></h1>
          <p>Sign in to manage products, variants, images and catalogue updates.</p>
          <form onSubmit={handleLogin} className="sa-admin-login-form">
            <label htmlFor="sa-admin-password">Panel password</label>
            <div className="sa-admin-password-field">
              <input id="sa-admin-password" type={showPassword ? "text" : "password"} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter your password" required/>
              <button type="button" className="sa-admin-password-toggle" onClick={() => setShowPassword((current) => !current)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword}>
                <Eye size={18} />
              </button>
            </div>
            {loginError && <p className="sa-admin-inline-error">{loginError}</p>}
            <button type="submit" className="sa-admin-primary-button"><ShieldCheck size={17}/> Unlock management panel</button>
          </form>
          <small>Authorised Saanko owners and clients only.</small>
        </div>
      </main>
    );
  }

  return (
    <main className="sa-admin-root">
      <header className="sa-admin-topbar">
        <div className="sa-admin-brand-lockup">
          <div className="sa-admin-brand-mark">S</div>
          <div><strong>SAANKO</strong><span>CATALOGUE MANAGEMENT</span></div>
        </div>
        <div className="sa-admin-top-actions">
          <span className="sa-admin-access"><ShieldCheck size={15}/> {role === "owner" ? "Owner access" : "Client access"}</span>
          <button type="button" className="sa-admin-quiet-button" onClick={() => void loadCatalogue()} disabled={loadingCatalogue}><RefreshCw size={15} className={loadingCatalogue ? "sa-admin-spin" : ""}/> Refresh</button>
          <button type="button" className="sa-admin-quiet-button" onClick={() => void handleLogout()}><LogOut size={15}/> Sign out</button>
        </div>
      </header>

      <div className="sa-admin-page-content">
        <section className="sa-admin-welcome-row">
          <div><span className="sa-admin-eyebrow">THE SAANKO EDIT</span><h1>Catalogue <em>Studio</em></h1><p>Manage your products, colour variants, sizes and imagery in one place.</p></div>
          <div className="sa-admin-welcome-actions">
            <button type="button" className="sa-admin-secondary-button" onClick={openNewProduct}><Plus size={17}/> New product</button>
            <button type="button" className="sa-admin-primary-button" onClick={() => void handlePublish()} disabled={!updates.length || publishing}>{publishing ? <LoaderCircle className="sa-admin-spin" size={17}/> : <CloudUpload size={17}/>} Upload {updates.length ? `${updates.length} update${updates.length === 1 ? "" : "s"}` : "updates"}</button>
          </div>
        </section>

        {successMessage && <div className="sa-admin-notice sa-admin-notice-success"><Check size={16}/>{successMessage}</div>}
        {globalError && <div className="sa-admin-notice sa-admin-notice-error"><X size={16}/>{globalError}</div>}

        {draft && (
          <section className="sa-admin-card sa-admin-editor-card" id="sa-admin-editor">
            <div className="sa-admin-section-heading">
              <div><span className="sa-admin-eyebrow">PRODUCT EDITOR</span><h2>{draft.productId ? "Edit product" : "Create a product"}</h2><p>{draft.productId ? "Changes will be staged first. The live catalogue changes only after Upload." : "Complete the product details, add variants and continue to stage it."}</p></div>
              <div className="sa-admin-heading-actions">
                {draft.productId && <button type="button" className="sa-admin-danger-ghost" onClick={() => void handleDeleteProduct(draft.productId!)} disabled={deletingProductId === draft.productId}><Trash2 size={15}/> Delete product</button>}
                <button type="button" className="sa-admin-icon-button" onClick={cancelEditor} aria-label="Cancel and close editor"><X size={19}/></button>
              </div>
            </div>

            <div className="sa-admin-form-grid sa-admin-product-fields">
              <label className="sa-admin-field sa-admin-field-wide"><span>Product title <b>*</b></span><input value={draft.title} onChange={(event) => updateDraft("title", event.target.value)} placeholder="Enter product title"/></label>
              <label className="sa-admin-field"><span>Category <b>*</b></span><select value={draft.category} onChange={(event) => setDraft((current) => current ? { ...current, category: event.target.value, subcategory: current.category === event.target.value ? current.subcategory : "" } : current)}><option value="">Select category</option>{Object.keys(CATEGORY_SUBCATEGORIES).map((category) => <option key={category} value={category}>{category}</option>)}</select></label>
              <label className="sa-admin-field"><span>Subcategory <b>*</b></span><select value={draft.subcategory} onChange={(event) => updateDraft("subcategory", event.target.value)}><option value="">Select subcategory</option>{(CATEGORY_SUBCATEGORIES[draft.category] ?? []).map((subcategory) => <option key={subcategory} value={subcategory}>{subcategory}</option>)}</select></label>
              <label className="sa-admin-field sa-admin-field-full"><span>Product description <small>Optional</small></span><textarea rows={2} value={draft.description} onChange={(event) => updateDraft("description", event.target.value)} placeholder="Describe the product"/></label>
              <label className="sa-admin-field sa-admin-field-full"><span>Product tags <small>Optional · comma separated</small></span><input value={draft.tagsText} onChange={(event) => updateDraft("tagsText", event.target.value)} placeholder="Trending, Festive, Floral"/></label>
              <label className="sa-admin-field"><span>Top highlights <small>Optional · key:value, one per line</small></span><textarea rows={3} value={draft.highlightsText} onChange={(event) => updateDraft("highlightsText", event.target.value)} placeholder={'Material: Cotton\nFit: Regular'}/></label>
              <label className="sa-admin-field"><span>Style <small>Optional · key:value, one per line</small></span><textarea rows={3} value={draft.styleText} onChange={(event) => updateDraft("styleText", event.target.value)} placeholder={'Occasion: Festive\nPattern: Floral'}/></label>
              <label className="sa-admin-field sa-admin-field-full"><span>About the product <small>Optional · one point per line</small></span><textarea rows={3} value={draft.aboutText} onChange={(event) => updateDraft("aboutText", event.target.value)} placeholder={'First product detail\nSecond product detail'}/></label>
              <div className="sa-admin-field sa-admin-field-full">
                <span>Size chart <small>Optional</small></span>
                <div className="sa-admin-size-chart-select-row">
                  <select value={draft.sizeChartRef} onChange={(event) => { if (event.target.value === "__create") openCreateChart(); else updateDraft("sizeChartRef", event.target.value); }}>
                    <option value="">No size chart</option>
                    {[...(catalogue?.sizeCharts ?? [])].sort((a, b) => a.chartName.localeCompare(b.chartName)).map((chart) => {
                      const edited = editedCharts.find((item) => item.sizeChartId === chart.sizeChartId);
                      const displayed = edited ?? chart;
                      return <option key={chart.sizeChartId} value={chart.sizeChartId}>{displayed.chartName} · {displayed.measurements.length} measurements</option>;
                    })}
                    {newCharts.map((chart) => <option key={chart.clientKey} value={chart.clientKey}>{chart.chartName} · {chart.measurements.length} measurements · New</option>)}
                    <option value="__create">＋ Create size chart…</option>
                  </select>
                  <button type="button" className="sa-admin-light-button" onClick={openCreateChart}><Plus size={15}/> Size chart</button>
                  {selectedChart() && <button type="button" className="sa-admin-link-button" onClick={() => setChartPreview(selectedChart() as AdminSizeChartRecord | DraftChart)}><Eye size={15}/> Preview</button>}
                  {selectedChart()?.sizeChartId && <button type="button" className="sa-admin-link-button" onClick={openEditChart}><Pencil size={15}/> Edit chart</button>}
                </div>
              </div>
            </div>

            <div className="sa-admin-variants-heading"><div><span className="sa-admin-eyebrow">COLOUR & INVENTORY</span><h3>Product variants</h3><p>Each variant represents one colour option and its images, availability and size pricing.</p></div><button type="button" className="sa-admin-secondary-button" onClick={addVariant}><Plus size={16}/> Add variant</button></div>

            <div className="sa-admin-variants-list">
              {draft.variants.map((variant, variantIndex) => (
                <article className="sa-admin-variant-card" key={variant.clientKey}>
                  <div className="sa-admin-variant-card-heading"><div><span className="sa-admin-variant-number">VARIANT {String(variantIndex + 1).padStart(2, "0")}</span><strong>{variant.color || "New colour"}</strong>{variant.variantId && <small>ID: {variant.variantId}</small>}</div><button type="button" className="sa-admin-danger-ghost" onClick={() => { if (window.confirm("Remove this variant from the product draft? Its R2 images will be removed after the product update is published, if no longer used.")) deleteVariant(variant.clientKey); }}><Trash2 size={15}/> Delete variant</button></div>
                  <div className="sa-admin-form-grid sa-admin-variant-fields">
                    <label className="sa-admin-field"><span>Colour name <b>*</b></span><input list={`sa-admin-colour-options-${variant.clientKey}`} value={variant.color} onChange={(event) => updateVariant(variant.clientKey, (item) => ({ ...item, color: event.target.value }))} placeholder="Type or select a colour"/><datalist id={`sa-admin-colour-options-${variant.clientKey}`}>{(catalogue?.colors ?? []).map((color) => <option value={color} key={color}/>)}</datalist></label>
                    <label className="sa-admin-field"><span>Colour hex <small>Optional</small></span><div className="sa-admin-colour-field"><input type="color" value={/^#[0-9a-f]{6}$/i.test(variant.colorHex) ? variant.colorHex : "#79521e"} onChange={(event) => updateVariant(variant.clientKey, (item) => ({ ...item, colorHex: event.target.value }))}/><input value={variant.colorHex} onChange={(event) => updateVariant(variant.clientKey, (item) => ({ ...item, colorHex: event.target.value }))} placeholder="#79521e"/></div></label>
                    <label className="sa-admin-field"><span>Availability</span><select value={variant.availability} onChange={(event) => updateVariant(variant.clientKey, (item) => ({ ...item, availability: event.target.value as AdminAvailability }))}><option>Available</option><option>Unavailable</option><option>Coming Soon</option></select></label>
                    <div className="sa-admin-field sa-admin-badge-field"><span>Badges <small>Optional · select or create</small></span><div className="sa-admin-badge-entry"><select value="" onChange={(event) => { const value = event.target.value; if (value) updateVariant(variant.clientKey, (item) => ({ ...item, badges: item.badges.includes(value) ? item.badges : [...item.badges, value] })); }}><option value="">Choose existing badge…</option>{(catalogue?.badges ?? []).map((badge) => <option key={badge} value={badge} disabled={variant.badges.includes(badge)}>{badge}</option>)}</select><input value={badgeInputs[variant.clientKey] ?? ""} onChange={(event) => setBadgeInputs((current) => ({ ...current, [variant.clientKey]: event.target.value }))} onKeyDown={(event) => { if (event.key === "Enter" || event.key === ",") { event.preventDefault(); addBadge(variant.clientKey); } }} placeholder="Or type a new badge"/><button type="button" onClick={() => addBadge(variant.clientKey)}><Plus size={14}/></button></div><div className="sa-admin-token-list">{variant.badges.map((badge) => <button type="button" key={badge} onClick={() => updateVariant(variant.clientKey, (item) => ({ ...item, badges: item.badges.filter((value) => value !== badge) }))}>{badge}<X size={12}/></button>)}</div></div>
                  </div>

                  <div className="sa-admin-image-section">
                    <div className="sa-admin-subsection-heading"><div><strong>Variant images</strong><small>Upload multiple images and drag them to change their display order.</small></div><label className="sa-admin-light-button sa-admin-upload-image"><ImagePlus size={15}/> Add images<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" multiple onChange={(event) => { void addImages(variant.clientKey, event.target.files); event.currentTarget.value = ""; }}/></label></div>
                    {variant.images.length ? <div className="sa-admin-image-grid">{variant.images.map((image, imageIndex) => (
                      <div className={`sa-admin-image-tile${dragImage?.variantKey === variant.clientKey && dragImage.index === imageIndex ? " is-dragging" : ""}`} key={image.id} draggable onDragStart={() => setDragImage({ variantKey: variant.clientKey, index: imageIndex })} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); if (dragImage?.variantKey === variant.clientKey) moveImage(variant.clientKey, dragImage.index, imageIndex); setDragImage(null); }} onDragEnd={() => setDragImage(null)}>
                        <img src={image.preview} alt={`${variant.color || "Variant"} image ${imageIndex + 1}`}/><span className="sa-admin-image-order">{imageIndex + 1}</span><button type="button" className="sa-admin-image-remove" onClick={() => removeImage(variant.clientKey, image.id)} aria-label="Remove image"><X size={13}/></button><div className="sa-admin-image-tile-controls"><button type="button" disabled={imageIndex === 0} onClick={() => moveImage(variant.clientKey, imageIndex, imageIndex - 1)} aria-label="Move image left"><ArrowUp size={13}/></button><button type="button" disabled={imageIndex === variant.images.length - 1} onClick={() => moveImage(variant.clientKey, imageIndex, imageIndex + 1)} aria-label="Move image right"><ArrowDown size={13}/></button></div>
                      </div>
                    ))}</div> : <label className="sa-admin-image-empty"><ImagePlus size={23}/><span>Choose product images</span><small>JPG, PNG or WebP · multiple files supported</small><input type="file" accept="image/jpeg,image/png,image/webp,image/avif" multiple onChange={(event) => { void addImages(variant.clientKey, event.target.files); event.currentTarget.value = ""; }}/></label>}
                  </div>


                </article>
              ))}
            </div>

            <div className="sa-admin-size-groups-section sa-admin-product-size-groups">
              <div className="sa-admin-variants-heading"><div><span className="sa-admin-eyebrow">SHARED SIZE & PRICE ROWS</span><h3>VariantSizes</h3><p>Each row can apply to one or multiple colour variants, just like the VariantSizes tab in Google Sheets.</p></div><button type="button" className="sa-admin-light-button" onClick={addSizeGroup}><Plus size={15}/> Add size row</button></div>
              {draft.sizeGroups.map((group, groupIndex) => (
                <div className="sa-admin-size-group-row" key={`product-size-group-${groupIndex}`}>
                  <div className="sa-admin-size-group-top"><strong>Pricing row {groupIndex + 1}</strong><small>{group.variantKeys.length} variant(s) selected</small>{draft.sizeGroups.length > 1 && <button type="button" className="sa-admin-icon-button sa-admin-icon-button-small" onClick={() => updateDraft("sizeGroups", draft.sizeGroups.filter((_, index) => index !== groupIndex))} aria-label="Remove size row"><Trash2 size={14}/></button>}</div>
                  <div className="sa-admin-size-group-variants"><span>Apply to variants <b>*</b></span><div>{draft.variants.map((variant, variantIndex) => <label key={variant.clientKey}><input type="checkbox" checked={group.variantKeys.includes(variant.clientKey)} onChange={() => toggleVariantForSizeGroup(groupIndex, variant.clientKey)}/><span>{variant.color.trim() || `Variant ${variantIndex + 1}`}{variant.variantId ? ` · ${variant.variantId}` : ""}</span></label>)}</div></div>
                  <div className="sa-admin-size-selector"><button type="button" className={group.sizes.length === ADMIN_SIZES.length ? "is-selected" : ""} onClick={() => toggleAllSizes(groupIndex)}>All</button>{ADMIN_SIZES.map((size) => <button type="button" key={size} className={group.sizes.includes(size) ? "is-selected" : ""} onClick={() => toggleSize(groupIndex, size)}>{size}</button>)}</div>
                  <div className="sa-admin-form-grid sa-admin-price-fields">
                    <label className="sa-admin-field"><span>Price (₹) <b>*</b></span><input type="number" min="0" step="0.01" value={group.price || ""} onChange={(event) => updateSizeGroup(groupIndex, (item) => ({ ...item, price: event.target.value === "" ? 0 : Number(event.target.value) }))} placeholder="0.00"/></label>
                    <label className="sa-admin-field"><span>Discount type</span><select value={group.discountType} onChange={(event) => updateSizeGroup(groupIndex, (item) => ({ ...item, discountType: event.target.value as AdminDiscountType, discountValue: event.target.value === "None" ? null : item.discountValue }))}><option>None</option><option>Percentage</option><option>Fixed Amount</option></select></label>
                    <label className="sa-admin-field"><span>Discount value <small>Optional</small></span><input type="number" min="0" step="0.01" disabled={group.discountType === "None"} value={group.discountValue ?? ""} onChange={(event) => updateSizeGroup(groupIndex, (item) => ({ ...item, discountValue: event.target.value === "" ? null : Number(event.target.value) }))} placeholder="—"/></label>
                    <label className="sa-admin-field"><span>Stock quantity <small>Optional</small></span><input type="number" min="0" step="1" value={group.stockQuantity ?? ""} onChange={(event) => updateSizeGroup(groupIndex, (item) => ({ ...item, stockQuantity: event.target.value === "" ? null : Number(event.target.value) }))} placeholder="Unlimited / not specified"/></label>
                  </div>
                  <small className="sa-admin-selection-summary">Selected sizes: {formatSizes(group.sizes)}</small>
                </div>
              ))}
            </div>
            {editorMessage && <p className="sa-admin-inline-error">{editorMessage}</p>}
            <div className="sa-admin-editor-footer"><button type="button" className="sa-admin-quiet-button" onClick={cancelEditor}><X size={16}/> Cancel</button><button type="button" className="sa-admin-primary-button" onClick={stageProduct}><Check size={16}/> Continue to Updates</button></div>
          </section>
        )}

        <section className="sa-admin-lower-grid">
          <section className="sa-admin-card sa-admin-updates-card">
            <div className="sa-admin-section-heading sa-admin-compact-heading"><div><span className="sa-admin-eyebrow">STAGING AREA</span><h2>Updates <span className="sa-admin-count">{updates.length}</span></h2><p>New products and edits waiting to publish.</p></div><button type="button" className="sa-admin-primary-button sa-admin-small-upload" onClick={() => void handlePublish()} disabled={!updates.length || publishing}>{publishing ? <LoaderCircle size={15} className="sa-admin-spin"/> : <Upload size={15}/>} Upload</button></div>
            {updates.length ? <div className="sa-admin-table-wrap"><table className="sa-admin-table"><thead><tr><th>Product</th><th>Type</th><th>Variants</th><th></th></tr></thead><tbody>{updates.map((update) => <tr key={update.id} className="sa-admin-clickable-row"><td><button type="button" className="sa-admin-row-title" onClick={() => openQueuedUpdate(update)}>{update.product.title || "Untitled product"}<small>{update.product.category} · {update.product.subcategory}</small></button></td><td><span className={`sa-admin-state-pill ${update.mode === "create" ? "is-new" : "is-edit"}`}>{update.mode === "create" ? "New" : "Edited"}</span></td><td>{update.product.variants.length}</td><td><button type="button" className="sa-admin-row-delete" onClick={() => removeQueuedUpdate(update.id)} aria-label="Remove staged update"><Trash2 size={15}/></button></td></tr>)}</tbody></table></div> : <div className="sa-admin-empty-state"><div><CloudUpload size={23}/></div><strong>No pending updates</strong><p>Products you create or edit will appear here before publishing.</p></div>}
            <div className="sa-admin-upload-explainer"><ShieldCheck size={15}/><span>Google Sheets is updated in one batch. Images are stored in R2 before the sheet changes are committed.</span></div>
          </section>

          <section className="sa-admin-card sa-admin-catalogue-card">
            <div className="sa-admin-section-heading sa-admin-compact-heading"><div><span className="sa-admin-eyebrow">LIVE PRODUCT DATA</span><h2>Catalogue <span className="sa-admin-count">{catalogue?.products.length ?? 0}</span></h2><p>Select a product to edit it. Delete removes it from Google Sheets.</p></div><div className="sa-admin-catalogue-tools"><label className="sa-admin-table-search"><Search size={15}/><input value={catalogueSearch} onChange={(event) => setCatalogueSearch(event.target.value)} placeholder="Find a product"/></label><button type="button" className="sa-admin-icon-button" onClick={() => void loadCatalogue()} disabled={loadingCatalogue} aria-label="Refresh catalogue"><RefreshCw size={15} className={loadingCatalogue ? "sa-admin-spin" : ""}/></button></div></div>
            {loadingCatalogue && !catalogue ? <div className="sa-admin-empty-state"><LoaderCircle className="sa-admin-spin"/><p>Loading catalogue from Google Sheets…</p></div> : filteredProducts.length ? <div className="sa-admin-catalogue-list">{filteredProducts.map((product) => (
              <article className="sa-admin-catalogue-row" key={product.productId}>
                <button type="button" className="sa-admin-catalogue-row-main" onClick={() => openCatalogueProduct(product)}>
                  <div className="sa-admin-variant-thumbs">{product.variants.slice(0, 4).map((variant) => <span key={variant.variantId} title={variant.color}>{variant.images[0] ? <img src={variant.images[0]} alt="" loading="lazy"/> : <i style={{ backgroundColor: variant.colorHex || "#d9c8ae" }}/>}</span>)}{product.variants.length > 4 && <small>+{product.variants.length - 4}</small>}</div>
                  <div className="sa-admin-catalogue-main-copy"><strong>{product.title}</strong><span>{product.category} · {product.subcategory}</span><small>{product.variants.length} variant(s) · {product.variants.map((variant) => variant.color).filter(Boolean).join(", ") || "No colours"}</small></div>
                </button>
                <div className="sa-admin-catalogue-meta"><span><b>Sizes</b>{[...new Set(product.variants.flatMap((variant) => variant.sizeGroups.flatMap((group) => group.sizes)))].join(", ") || "—"}</span><span><b>Size chart</b>{product.sizeChartName || "Not selected"}</span></div>
                <div className="sa-admin-catalogue-row-actions">{queuedProductIds.has(product.productId) && <span className="sa-admin-state-pill is-edit">Staged</span>}<button type="button" className="sa-admin-row-delete" onClick={() => void handleDeleteProduct(product.productId)} disabled={deletingProductId === product.productId} aria-label={`Delete ${product.title}`}>{deletingProductId === product.productId ? <LoaderCircle size={15} className="sa-admin-spin"/> : <Trash2 size={15}/>}</button></div>
              </article>
            ))}</div> : <div className="sa-admin-empty-state"><Search size={22}/><strong>No matching products</strong><p>Try another product title, colour or category.</p></div>}
          </section>
        </section>
        <footer className="sa-admin-footer-note">SAANKO · PRIVATE CATALOGUE MANAGEMENT <span>Drafts and staged updates are saved in this browser automatically. Live changes take effect only after Upload.</span></footer>
      </div>

      {chartModalOpen && chartDraft && (
        <div className="sa-admin-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setChartModalOpen(false); }}>
          <section className="sa-admin-modal sa-admin-chart-modal" role="dialog" aria-modal="true" aria-labelledby="sa-admin-chart-title">
            <header><div><span className="sa-admin-eyebrow">SIZE CHART {chartDraft.sizeChartId ? "EDITOR" : "CREATION"}</span><h2 id="sa-admin-chart-title">{chartDraft.sizeChartId ? "Edit size chart" : "New size chart"}</h2></div><button type="button" className="sa-admin-icon-button" onClick={() => setChartModalOpen(false)} aria-label="Close size chart"><X size={18}/></button></header>
            <label className="sa-admin-field"><span>Size chart name <b>*</b></span><input value={chartDraft.chartName} onChange={(event) => setChartDraft((current) => current ? { ...current, chartName: event.target.value } : current)} placeholder="e.g. Men's Kurta Size Chart"/></label>
            <div className="sa-admin-chart-measurements">{chartDraft.measurements.map((row, index) => <div className="sa-admin-measurement-row" key={index}><div className="sa-admin-measurement-heading"><strong>Measurement {index + 1}</strong>{chartDraft.measurements.length > 1 && <button type="button" className="sa-admin-row-delete" onClick={() => setChartDraft((current) => current ? { ...current, measurements: current.measurements.filter((_, rowIndex) => rowIndex !== index) } : current)} aria-label="Remove measurement"><Trash2 size={14}/></button>}</div><label className="sa-admin-field"><span>Measurement name</span><input value={row.measurement} onChange={(event) => updateChartMeasurement(index, "measurement", event.target.value)} placeholder="Chest, Length, Sleeve Length"/></label><label className="sa-admin-field"><span>Unit</span><select value={row.unit} onChange={(event) => updateChartMeasurement(index, "unit", event.target.value)}><option value="inches">Inches</option><option value="cm">cm</option></select></label><div className="sa-admin-chart-values">{ADMIN_SIZES.map((size) => <label key={size}><span>{size}</span><input value={row.values[size] ?? ""} onChange={(event) => updateChartValue(index, size, event.target.value)} placeholder="—"/></label>)}</div></div>)}</div>
            <button type="button" className="sa-admin-light-button" onClick={addChartMeasurement}><Plus size={15}/> Add measurement row</button>
            <div className="sa-admin-modal-footer"><button type="button" className="sa-admin-quiet-button" onClick={() => setChartModalOpen(false)}>Cancel</button><button type="button" className="sa-admin-primary-button" onClick={saveChartDraft}><Check size={15}/> {chartDraft.sizeChartId ? "Save changes" : "Save size chart"}</button></div>
          </section>
        </div>
      )}

      {chartPreview && (
        <div className="sa-admin-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setChartPreview(null); }}>
          <section className="sa-admin-modal sa-admin-chart-preview" role="dialog" aria-modal="true" aria-labelledby="sa-admin-chart-preview-title">
            <header><div><span className="sa-admin-eyebrow">SIZE REFERENCE</span><h2 id="sa-admin-chart-preview-title">{chartPreview.chartName}</h2><p>{chartPreview.measurements.length} measurement rows</p></div><button type="button" className="sa-admin-icon-button" onClick={() => setChartPreview(null)} aria-label="Close preview"><X size={18}/></button></header>
            <div className="sa-admin-preview-table-wrap"><table className="sa-admin-preview-table"><thead><tr><th>Measurement</th>{ADMIN_SIZES.map((size) => <th key={size}>{size}</th>)}</tr></thead><tbody>{chartPreview.measurements.map((measurement, index) => <tr key={`${measurement.measurement}-${index}`}><th>{measurement.measurement} <small>{measurement.unit}</small></th>{ADMIN_SIZES.map((size) => <td key={size}>{measurement.values[size] || "—"}</td>)}</tr>)}</tbody></table></div>
            <div className="sa-admin-modal-footer"><button type="button" className="sa-admin-primary-button" onClick={() => setChartPreview(null)}>Close</button></div>
          </section>
        </div>
      )}
    </main>
  );
}
