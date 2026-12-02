import { useState } from 'react';
import { Check, FolderOpen, Palette, Plus, Star, Trash2, Upload, X } from 'lucide-react';
import { formatCurrency, sanitizeId } from '../lib/format';
import { STUDIO_ASSET_OPTIONS } from '../lib/seedData';
import {
  DriveFileItem,
  ensureDriveFolder,
  listDriveImages,
  uploadImageToDrive,
} from '../lib/workspace';
import type {
  OwnerWorkspaceConfig,
  Product,
  ProductCategory,
  ProductGender,
  ProductVariant,
  ProductVariantMode,
  PublicStoreConfig,
} from '../types';
import { ConfirmActionModal } from './ConfirmActionModal';
import { ProductImage } from './ProductImage';

const MAX_ALBUM_PHOTOS = 8;
const MAX_VARIANTS = 6;
const QUICK_COLOR_PRESETS: { label: string; hex: string }[] = [
  { label: 'Rosa Boutique', hex: '#B5446E' },
  { label: 'Dorado', hex: '#D4AF37' },
  { label: 'Negro', hex: '#1C1917' },
  { label: 'Blanco', hex: '#F5F5F4' },
  { label: 'Vino', hex: '#7A1C3D' },
  { label: 'Esmeralda', hex: '#1F7A4C' },
  { label: 'Azul Zafiro', hex: '#1D4ED8' },
];

interface ProductEditorModalProps {
  product: Product | null;
  isNew: boolean;
  storeConfig: PublicStoreConfig;
  workspaceConfig: OwnerWorkspaceConfig;
  hasWorkspaceToken: boolean;
  isLoggingIn?: boolean;
  authError?: string | null;
  getToken: () => Promise<string | null>;
  onReconnectGoogle: () => Promise<string | null> | void;
  onInvalidateWorkspaceToken?: () => void;
  onUpdateWorkspaceFolder: (folderId: string, folderName: string) => Promise<void>;
  onSaveProduct: (product: Omit<Product, 'createdAt' | 'updatedAt'>, isNew: boolean) => Promise<void>;
  onClose: () => void;
}

function buildInitialAlbum(product: Product | null): string[] {
  if (!product) return [];
  const merged = [product.imageUrl, ...(product.galleryUrls || [])]
    .map((u) => (typeof u === 'string' ? u.trim() : ''))
    .filter(Boolean);
  return Array.from(new Set(merged)).slice(0, MAX_ALBUM_PHOTOS);
}

export function ProductEditorModal({
  product,
  isNew,
  storeConfig,
  workspaceConfig,
  hasWorkspaceToken,
  isLoggingIn = false,
  authError = null,
  getToken,
  onReconnectGoogle,
  onInvalidateWorkspaceToken,
  onUpdateWorkspaceFolder,
  onSaveProduct,
  onClose,
}: ProductEditorModalProps) {
  const [sku, setSku] = useState(
    product?.sku || `LIR-${Math.floor(100 + Math.random() * 900)}`
  );
  const [name, setName] = useState(product?.name || '');
  const [category, setCategory] = useState<ProductCategory>(product?.category || 'Perfumes');
  const [gender, setGender] = useState<ProductGender>(product?.gender || 'Unisex');
  const [subtitle, setSubtitle] = useState(product?.subtitle || '');
  const [description, setDescription] = useState(product?.description || '');
  const [occasionTag, setOccasionTag] = useState(product?.occasionTag || '');
  const [isBestSeller, setIsBestSeller] = useState<boolean>(Boolean(product?.isBestSeller));
  const [price, setPrice] = useState<number>(product?.price || 12000);
  const [promoActive, setPromoActive] = useState<boolean>(Boolean(product?.promoActive));
  const [compareAtPrice, setCompareAtPrice] = useState<number>(product?.compareAtPrice || 0);
  const [promoTrigger, setPromoTrigger] = useState<string>(product?.promoTrigger || '');
  const [cost, setCost] = useState<number>(product?.cost ?? 6000);
  const [stock, setStock] = useState<number>(product?.stock ?? 10);
  const [minStock, setMinStock] = useState<number>(product?.minStock ?? 3);

  const [galleryUrls, setGalleryUrls] = useState<string[]>(() => buildInitialAlbum(product));
  const [driveFileId, setDriveFileId] = useState(product?.driveFileId || '');
  const [urlDraft, setUrlDraft] = useState('');
  const [active, setActive] = useState<boolean>(product?.active ?? true);

  // References / Variants (1 to 6, by Name or Color)
  const [hasVariants, setHasVariants] = useState<boolean>(
    Boolean(product?.variants && product.variants.length > 0)
  );
  const [variantMode, setVariantMode] = useState<ProductVariantMode>(
    product?.variantMode === 'color' ? 'color' : 'nombre'
  );
  const [variants, setVariants] = useState<ProductVariant[]>(() => {
    if (product?.variants && product.variants.length > 0) {
      return product.variants.slice(0, MAX_VARIANTS).map((v, i) => ({
        id: v.id || `var_${i + 1}`,
        label: v.label || `Ref ${i + 1}`,
        colorHex: v.colorHex || QUICK_COLOR_PRESETS[i % QUICK_COLOR_PRESETS.length].hex,
      }));
    }
    return [
      { id: 'var_1', label: 'Referencia 1', colorHex: '#B5446E' },
      { id: 'var_2', label: 'Referencia 2', colorHex: '#D4AF37' },
    ];
  });

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Google Drive image upload & picker state
  const [pendingUploadFiles, setPendingUploadFiles] = useState<File[]>([]);
  const [awaitingWorkspaceForFile, setAwaitingWorkspaceForFile] = useState(false);
  const [uploadingToDrive, setUploadingToDrive] = useState(false);
  const [uploadProgressText, setUploadProgressText] = useState('');
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveSuccess, setDriveSuccess] = useState<string | null>(null);
  const [drivePickerOpen, setDrivePickerOpen] = useState(false);
  const [driveImages, setDriveImages] = useState<DriveFileItem[]>([]);
  const [loadingDrive, setLoadingDrive] = useState(false);

  const coverUrl = galleryUrls[0] || '';
  const remainingSlots = Math.max(0, MAX_ALBUM_PHOTOS - galleryUrls.length);
  const marginValue = (Number(price) || 0) - (Number(cost) || 0);
  const marginPct = price > 0 ? Math.round((marginValue / price) * 100) : 0;
  const promoDiscountPct =
    promoActive && compareAtPrice > price && price > 0
      ? Math.round(((compareAtPrice - price) / compareAtPrice) * 100)
      : 0;

  const handleSetVariantCount = (targetCount: number) => {
    const clamped = Math.max(1, Math.min(MAX_VARIANTS, targetCount));
    setHasVariants(true);
    setVariants((prev) => {
      if (prev.length >= clamped) {
        return prev.slice(0, clamped);
      }
      const next = [...prev];
      while (next.length < clamped) {
        const idx = next.length;
        const preset = QUICK_COLOR_PRESETS[idx % QUICK_COLOR_PRESETS.length];
        next.push({
          id: `var_${idx + 1}_${Math.random().toString(36).slice(2, 5)}`,
          label: variantMode === 'color' ? preset.label : `Referencia ${idx + 1}`,
          colorHex: preset.hex,
        });
      }
      return next;
    });
  };

  const handleSwitchVariantMode = (nextMode: ProductVariantMode) => {
    setVariantMode(nextMode);
    setVariants((prev) =>
      prev.map((v, i) => ({
        ...v,
        colorHex: v.colorHex || QUICK_COLOR_PRESETS[i % QUICK_COLOR_PRESETS.length].hex,
      }))
    );
  };

  const appendUrlsToAlbum = (urls: string[]) => {
    setGalleryUrls((prev) => {
      const cleanIncoming = urls.map((u) => u.trim().slice(0, 1000)).filter(Boolean);
      return Array.from(new Set([...prev, ...cleanIncoming])).slice(0, MAX_ALBUM_PHOTOS);
    });
  };

  const handleSetAsCover = (index: number) => {
    setGalleryUrls((prev) => {
      if (index <= 0 || index >= prev.length) return prev;
      const target = prev[index];
      return [target, ...prev.filter((_, i) => i !== index)];
    });
  };

  const handleRemovePhoto = (index: number) => {
    setGalleryUrls((prev) => prev.filter((_, i) => i !== index));
  };

  const handleAddUrlDraft = () => {
    const clean = urlDraft.trim();
    if (!clean) return;
    if (galleryUrls.length >= MAX_ALBUM_PHOTOS) {
      setDriveError(`Puedes guardar máximo ${MAX_ALBUM_PHOTOS} fotos por producto.`);
      return;
    }
    appendUrlsToAlbum([clean]);
    setUrlDraft('');
    setDriveError(null);
    setDriveSuccess('Foto agregada al álbum del producto.');
  };

  const uploadFilesWithToken = async (files: File[], token: string) => {
    if (files.length === 0) return;
    setUploadingToDrive(true);
    setDriveError(null);
    setDriveSuccess(null);
    setErrorMsg(null);

    try {
      let folderId = workspaceConfig.driveFolderId;
      if (!folderId) {
        const folder = await ensureDriveFolder(token);
        folderId = folder.id;
        await onUpdateWorkspaceFolder(folder.id, folder.name);
      }

      const filesToUpload = files.slice(0, Math.max(1, MAX_ALBUM_PHOTOS - galleryUrls.length));
      const newUrls: string[] = [];
      let firstFileId = driveFileId;

      for (let i = 0; i < filesToUpload.length; i += 1) {
        setUploadProgressText(
          filesToUpload.length > 1
            ? `Subiendo foto ${i + 1} de ${filesToUpload.length}...`
            : 'Subiendo foto...'
        );
        const uploaded = await uploadImageToDrive(token, filesToUpload[i], folderId);
        newUrls.push(uploaded.imageUrl);
        if (!firstFileId) {
          firstFileId = uploaded.fileId;
        }
      }

      appendUrlsToAlbum(newUrls);
      if (firstFileId && !driveFileId) {
        setDriveFileId(firstFileId);
      }
      setPendingUploadFiles([]);
      setAwaitingWorkspaceForFile(false);
      setDriveSuccess(
        newUrls.length === 1
          ? '1 foto subida y agregada al álbum.'
          : `${newUrls.length} fotos subidas y agregadas al álbum.`
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'No se pudieron subir las imágenes a Google Drive.';
      const needsReconnect =
        msg.includes('Faltan permisos') ||
        msg.includes('expiró') ||
        msg.toLowerCase().includes('insufficient');
      if (needsReconnect) {
        onInvalidateWorkspaceToken?.();
        setAwaitingWorkspaceForFile(true);
      } else {
        setPendingUploadFiles([]);
        setAwaitingWorkspaceForFile(false);
      }
      setDriveError(msg);
      setErrorMsg(msg);
    } finally {
      setUploadingToDrive(false);
      setUploadProgressText('');
    }
  };

  const handleFilesChosen = async (fileList: FileList) => {
    setDriveError(null);
    setDriveSuccess(null);
    setErrorMsg(null);
    if (remainingSlots <= 0) {
      setDriveError(`Ya tienes el máximo de ${MAX_ALBUM_PHOTOS} fotos en este álbum.`);
      return;
    }

    const picked = Array.from(fileList).slice(0, remainingSlots);
    if (picked.length === 0) return;

    const token = await getToken();
    if (!token) {
      setPendingUploadFiles(picked);
      setAwaitingWorkspaceForFile(true);
      setDriveError(
        'Conecta Google Workspace y marca «Seleccionar todo» en la ventana de Google para subir tus fotos a Drive.'
      );
      return;
    }
    setAwaitingWorkspaceForFile(false);
    setPendingUploadFiles(picked);
  };

  const handleConnectAndUpload = async () => {
    setDriveError(null);
    setDriveSuccess(null);
    const maybeToken = await onReconnectGoogle();
    const token = typeof maybeToken === 'string' && maybeToken ? maybeToken : await getToken();
    if (!token) {
      setDriveError(
        'No se recibieron los permisos de Google Drive. Vuelve a intentar y marca la casilla «Seleccionar todo» en la ventana de Google.'
      );
      return;
    }
    if (pendingUploadFiles.length > 0) {
      await uploadFilesWithToken(pendingUploadFiles, token);
    } else {
      setAwaitingWorkspaceForFile(false);
      setDriveSuccess('Google Workspace conectado. Ya puedes subir o elegir fotos de Drive.');
    }
  };

  const handleConfirmDriveUpload = async () => {
    if (pendingUploadFiles.length === 0) return;
    const token = await getToken();
    if (!token) {
      onInvalidateWorkspaceToken?.();
      setAwaitingWorkspaceForFile(true);
      setDriveError('Tu sesión de Google Workspace expiró. Reconecta Google para subir a Drive.');
      return;
    }
    await uploadFilesWithToken(pendingUploadFiles, token);
  };

  const handleOpenDrivePicker = async () => {
    setErrorMsg(null);
    setDriveError(null);
    const token = await getToken();
    if (!token) {
      onInvalidateWorkspaceToken?.();
      setDriveError('Conecta Google Workspace primero para ver y elegir tus fotos de Google Drive.');
      return;
    }
    setDrivePickerOpen(true);
    setLoadingDrive(true);
    try {
      const files = await listDriveImages(token);
      setDriveImages(files);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error leyendo Google Drive.';
      if (msg.includes('Faltan permisos') || msg.includes('expiró')) {
        onInvalidateWorkspaceToken?.();
        setDrivePickerOpen(false);
      }
      setDriveError(msg);
      setErrorMsg(msg);
    } finally {
      setLoadingDrive(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!name.trim() || !sku.trim()) {
      setErrorMsg('Nombre y SKU son obligatorios.');
      return;
    }
    if ((Number(price) || 0) <= 0) {
      setErrorMsg('El precio de venta debe ser mayor a 0.');
      return;
    }

    const finalAlbum = Array.from(
      new Set([
        ...galleryUrls,
        ...(urlDraft.trim() ? [urlDraft.trim().slice(0, 1000)] : []),
      ])
    ).slice(0, MAX_ALBUM_PHOTOS);

    const finalVariants: ProductVariant[] = hasVariants
      ? variants
          .map((v, i) => {
            const cleanLabel = v.label.trim().slice(0, 40);
            if (!cleanLabel) return null;
            return {
              id: (v.id || `var_${i + 1}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || `var_${i + 1}`,
              label: cleanLabel,
              ...(variantMode === 'color'
                ? { colorHex: (v.colorHex || '#B5446E').slice(0, 20) }
                : {}),
            };
          })
          .filter((v): v is ProductVariant => Boolean(v))
          .slice(0, MAX_VARIANTS)
      : [];

    setSaving(true);
    try {
      const id = product?.id || sanitizeId('prod');
      await onSaveProduct(
        {
          id,
          sku: sku.trim().slice(0, 40),
          name: name.trim().slice(0, 120),
          category,
          gender,
          subtitle: subtitle.trim().slice(0, 120),
          description: description.trim().slice(0, 600),
          occasionTag: occasionTag.trim().slice(0, 50),
          isBestSeller,
          variantMode,
          variants: finalVariants,
          price: Number(price),
          compareAtPrice: promoActive ? Math.max(0, Number(compareAtPrice) || 0) : 0,
          promoActive,
          promoTrigger: promoActive ? promoTrigger.trim().slice(0, 60) : '',
          cost: Math.max(0, Number(cost) || 0),
          stock: Math.max(0, Math.round(Number(stock) || 0)),
          minStock: Math.max(0, Math.round(Number(minStock) || 0)),
          imageUrl: (finalAlbum[0] || '').slice(0, 1000),
          driveFileId: driveFileId.trim().slice(0, 200),
          galleryUrls: finalAlbum,
          active,
        },
        isNew
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al guardar el producto.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/50 backdrop-blur-[2px] p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="product-editor-title"
      >
        <div className="bg-white border border-stone-200 rounded-xl max-w-2xl w-full shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
          <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between bg-[#FDF2F6]">
            <h2
              id="product-editor-title"
              className="text-xl font-display font-semibold text-stone-900"
            >
              {isNew ? 'Nuevo Perfume o Accesorio' : `Editar: ${product?.name}`}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              className="p-1.5 text-stone-400 hover:text-stone-800 rounded-md cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5">
            {/* Core Product Details (immediately visible when editing) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">SKU *</label>
                <input
                  type="text"
                  required
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-stone-700 mb-1">Nombre *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ej. Vainilla Imperial 100ml"
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Categoría *</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ProductCategory)}
                  className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg"
                >
                  <option value="Perfumes">Perfumes</option>
                  <option value="Accesorios">Accesorios</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#B5446E] mb-1">
                  Para quién (Mujer / Hombre) *
                </label>
                <div className="grid grid-cols-3 gap-1 p-1 bg-[#FDF2F6] border border-[#E7C2D1] rounded-lg">
                  {(['Mujer', 'Hombre', 'Unisex'] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setGender(g)}
                      className={`py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                        gender === g
                          ? 'bg-[#B5446E] text-white shadow-sm'
                          : 'text-stone-700 hover:bg-white'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Notas olfativas o material
                </label>
                <input
                  type="text"
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  placeholder="Ej. Madera · Ámbar · 100 ml"
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">
                Descripción para el catálogo
              </label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start p-3.5 bg-[#FDF2F6]/70 border border-[#E7C2D1] rounded-lg">
              <div className="sm:col-span-8 space-y-1.5">
                <label className="block text-xs font-semibold text-stone-800">
                  Etiqueta por Ocasión (opcional)
                </label>
                <input
                  type="text"
                  maxLength={50}
                  value={occasionTag}
                  onChange={(e) => setOccasionTag(e.target.value)}
                  placeholder="Ej. Noche, Ejecutivo, Diario, Cita, Regalo Especial"
                  className="w-full px-3 py-1.5 text-xs bg-white border border-stone-300 rounded-lg"
                />
                <div className="flex flex-wrap gap-1">
                  {(['Noche', 'Ejecutivo', 'Diario', 'Cita / Romántico', 'Regalo Especial', 'Fresco', 'Fiesta'] as const).map(
                    (preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() =>
                          setOccasionTag((prev) => (prev === preset ? '' : preset))
                        }
                        className={`px-2 py-0.5 text-[10px] font-medium rounded border cursor-pointer ${
                          occasionTag === preset
                            ? 'bg-[#B5446E] text-white border-[#B5446E]'
                            : 'bg-white text-stone-700 border-stone-200 hover:border-stone-400'
                        }`}
                      >
                        {preset}
                      </button>
                    )
                  )}
                </div>
              </div>

              <div className="sm:col-span-4 flex flex-col justify-center h-full pt-1">
                <label className="inline-flex items-start gap-2 p-2.5 bg-white border border-[#E7C2D1] rounded-lg cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isBestSeller}
                    onChange={(e) => setIsBestSeller(e.target.checked)}
                    className="mt-0.5 rounded border-stone-300"
                  />
                  <div>
                    <span className="block text-xs font-semibold text-stone-900">
                      Más Vendido
                    </span>
                    <span className="block text-[10px] text-stone-500 leading-tight mt-0.5">
                      Destaca este producto con etiqueta «Más Vendido» cuando esté activo en Marketing.
                    </span>
                  </div>
                </label>
              </div>
            </div>

            {/* Multiple References / Variants (1 to 6, by Name or Color) */}
            <div className="p-4 bg-stone-50 border border-stone-200 rounded-xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-stone-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasVariants}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setHasVariants(checked);
                      if (checked && variants.length === 0) {
                        handleSetVariantCount(2);
                      }
                    }}
                    className="rounded border-stone-300"
                  />
                  <Palette className="w-3.5 h-3.5 text-[#B5446E]" />
                  <span>Este producto viene con varias referencias (1 a {MAX_VARIANTS})</span>
                </label>

                {hasVariants && (
                  <div className="inline-flex items-center gap-1 p-0.5 bg-white border border-stone-200 rounded-lg">
                    {(
                      [
                        { value: 'nombre', label: 'Por Nombre' },
                        { value: 'color', label: 'Por Color' },
                      ] as const
                    ).map((modeOpt) => (
                      <button
                        key={modeOpt.value}
                        type="button"
                        onClick={() => handleSwitchVariantMode(modeOpt.value)}
                        className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                          variantMode === modeOpt.value
                            ? 'bg-[#B5446E] text-white'
                            : 'text-stone-700 hover:bg-stone-100'
                        }`}
                      >
                        {modeOpt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {hasVariants && (
                <div className="space-y-3 pt-1 border-t border-stone-200">
                  <p className="text-[11px] font-medium text-[#B5446E] bg-[#FDF2F6] border border-[#E7C2D1] rounded-md px-2.5 py-1.5">
                    En el catálogo el cliente verá que cualquier referencia que elija vale el precio del producto ({formatCurrency(Number(price) || 0, storeConfig.currency)} c/u) y si selecciona 2 o más, la tienda suma el valor total automáticamente.
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-stone-600">
                      Elige cuántas referencias tiene este producto (1 a {MAX_VARIANTS}):
                    </span>
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5, 6].map((num) => (
                        <button
                          key={num}
                          type="button"
                          onClick={() => handleSetVariantCount(num)}
                          className={`w-7 h-7 text-xs font-semibold rounded-md border transition-colors cursor-pointer ${
                            variants.length === num
                              ? 'bg-stone-900 text-white border-stone-900'
                              : 'bg-white text-stone-700 border-stone-300 hover:bg-stone-100'
                          }`}
                        >
                          {num}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    {variants.map((variant, idx) => (
                      <div
                        key={variant.id}
                        className="flex flex-wrap sm:flex-nowrap items-center gap-2 p-2 bg-white border border-stone-200 rounded-lg"
                      >
                        <span className="text-[11px] font-mono text-stone-400 w-5 text-center shrink-0">
                          {idx + 1}.
                        </span>

                        {variantMode === 'color' && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <input
                              type="color"
                              value={variant.colorHex || '#B5446E'}
                              onChange={(e) =>
                                setVariants((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, colorHex: e.target.value } : item
                                  )
                                )
                              }
                              aria-label={`Color referencia ${idx + 1}`}
                              className="w-7 h-7 p-0.5 rounded border border-stone-300 bg-white cursor-pointer"
                            />
                            <div className="hidden sm:flex items-center gap-1">
                              {QUICK_COLOR_PRESETS.slice(0, 5).map((preset) => (
                                <button
                                  key={preset.hex}
                                  type="button"
                                  title={preset.label}
                                  onClick={() =>
                                    setVariants((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? {
                                              ...item,
                                              colorHex: preset.hex,
                                              label:
                                                item.label.startsWith('Referencia ') ||
                                                QUICK_COLOR_PRESETS.some((p) => p.label === item.label)
                                                  ? preset.label
                                                  : item.label,
                                            }
                                          : item
                                      )
                                    )
                                  }
                                  className={`w-4 h-4 rounded-full border cursor-pointer ${
                                    variant.colorHex === preset.hex
                                      ? 'ring-2 ring-stone-900 border-white'
                                      : 'border-stone-300'
                                  }`}
                                  style={{ backgroundColor: preset.hex }}
                                />
                              ))}
                            </div>
                          </div>
                        )}

                        <input
                          type="text"
                          maxLength={40}
                          value={variant.label}
                          onChange={(e) =>
                            setVariants((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, label: e.target.value } : item
                              )
                            )
                          }
                          placeholder={
                            variantMode === 'color'
                              ? 'Ej. Dorado, Rosa, Negro...'
                              : 'Ej. Yara Rosa, Yara Candy, 100 ml...'
                          }
                          className="flex-1 min-w-[140px] px-2.5 py-1.5 text-xs border border-stone-300 rounded-md"
                        />

                        {variants.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setVariants((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label={`Quitar referencia ${idx + 1}`}
                            className="p-1 text-stone-400 hover:text-red-700 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Album & Image Section */}
            <div className="p-4 bg-[#FDF2F6] border border-stone-200 rounded-xl space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
                <div className="sm:col-span-4 aspect-[4/3] rounded-lg overflow-hidden border border-stone-200 bg-white relative">
                  <ProductImage
                    src={coverUrl}
                    alt={name || 'Foto portada'}
                    category={category}
                  />
                  {galleryUrls.length > 0 && (
                    <span className="absolute bottom-2 left-2 px-2 py-0.5 text-[10px] font-semibold bg-stone-900/80 text-white rounded">
                      Portada · {galleryUrls.length}/{MAX_ALBUM_PHOTOS}
                    </span>
                  )}
                </div>

                <div className="sm:col-span-8 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-stone-800">
                      Álbum de fotos del producto (hasta {MAX_ALBUM_PHOTOS} fotos)
                    </p>
                    <span className="text-[11px] text-stone-500 tabular-nums">
                      {galleryUrls.length} / {MAX_ALBUM_PHOTOS}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <label
                      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white rounded-lg transition-colors ${
                        remainingSlots <= 0 || uploadingToDrive
                          ? 'bg-stone-400 cursor-not-allowed'
                          : 'bg-stone-900 hover:bg-stone-800 cursor-pointer'
                      }`}
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>
                        {uploadingToDrive
                          ? uploadProgressText || 'Subiendo...'
                          : galleryUrls.length > 0
                            ? 'Agregar fotos a Drive'
                            : 'Montar fotos a Drive'}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        disabled={uploadingToDrive || remainingSlots <= 0}
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files && e.target.files.length > 0) {
                            void handleFilesChosen(e.target.files);
                          }
                          e.target.value = '';
                        }}
                      />
                    </label>

                    <button
                      type="button"
                      disabled={remainingSlots <= 0}
                      onClick={handleOpenDrivePicker}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-800 bg-white border border-stone-300 rounded-lg hover:bg-stone-50 disabled:opacity-50 cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-[#B5446E]" />
                      <span>Elegir de Google Drive</span>
                    </button>
                  </div>

                  {!hasWorkspaceToken && (
                    <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg space-y-2">
                      <p className="text-[11px] text-amber-900 leading-snug">
                        {pendingUploadFiles.length > 0 && awaitingWorkspaceForFile
                          ? `${pendingUploadFiles.length} foto(s) lista(s). Conecta Google Workspace para subirlas a tu Drive:`
                          : 'Google Drive no está conectado en esta sesión. Conéctalo para subir o agregar más fotos:'}
                      </p>
                      <button
                        type="button"
                        onClick={() => void handleConnectAndUpload()}
                        disabled={isLoggingIn || uploadingToDrive}
                        className="px-3 py-1.5 text-[11px] font-semibold text-stone-900 bg-white border border-amber-300 rounded-md hover:bg-amber-100 disabled:opacity-60 cursor-pointer"
                      >
                        {isLoggingIn
                          ? 'Conectando...'
                          : uploadingToDrive
                            ? uploadProgressText || 'Subiendo...'
                            : pendingUploadFiles.length > 0 && awaitingWorkspaceForFile
                              ? 'Conectar Google y subir fotos'
                              : 'Conectar Google Workspace'}
                      </button>
                    </div>
                  )}

                  {(driveError || authError) && (
                    <p className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 leading-snug">
                      {driveError || authError}
                    </p>
                  )}

                  {driveSuccess && (
                    <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 leading-snug">
                      {driveSuccess}
                    </p>
                  )}

                  <div>
                    <label className="block text-[11px] text-stone-500 mb-1">
                      Agregar foto por URL o enlace directo
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={urlDraft}
                        onChange={(e) => setUrlDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddUrlDraft();
                          }
                        }}
                        placeholder="https://..."
                        className="flex-1 px-3 py-1.5 text-xs bg-white border border-stone-300 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={handleAddUrlDraft}
                        disabled={!urlDraft.trim() || remainingSlots <= 0}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-stone-800 bg-white border border-stone-300 rounded-lg hover:bg-stone-50 disabled:opacity-50 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Agregar</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {STUDIO_ASSET_OPTIONS.map((opt) => (
                      <button
                        key={opt.url}
                        type="button"
                        disabled={remainingSlots <= 0}
                        onClick={() => {
                          appendUrlsToAlbum([opt.url]);
                          setDriveError(null);
                        }}
                        className="px-2 py-1 text-[11px] bg-white border border-stone-200 rounded hover:border-stone-400 text-stone-600 disabled:opacity-50 cursor-pointer"
                      >
                        + {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Album Thumbnail Strip */}
              {galleryUrls.length > 0 && (
                <div className="pt-3 border-t border-stone-200/80 space-y-2">
                  <p className="text-[11px] font-medium text-stone-600">
                    Fotos en el álbum ({galleryUrls.length}): toca la estrella para elegir cuál va de portada o la X para quitar.
                  </p>
                  <div className="grid grid-cols-4 sm:grid-cols-6 gap-2.5">
                    {galleryUrls.map((url, idx) => (
                      <div
                        key={`${url}-${idx}`}
                        className={`relative rounded-lg overflow-hidden border bg-white aspect-square group ${
                          idx === 0 ? 'border-[#B5446E] ring-2 ring-[#B5446E]/30' : 'border-stone-200'
                        }`}
                      >
                        <ProductImage
                          src={url}
                          alt={`${name || 'Foto'} ${idx + 1}`}
                          category={category}
                        />
                        <button
                          type="button"
                          onClick={() => handleRemovePhoto(idx)}
                          aria-label={`Quitar foto ${idx + 1}`}
                          className="absolute top-1 right-1 w-5 h-5 rounded-full bg-stone-900/75 text-white flex items-center justify-center hover:bg-red-700 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                        {idx === 0 ? (
                          <span className="absolute bottom-1 left-1 px-1.5 py-0.5 text-[9px] font-semibold bg-[#B5446E] text-white rounded">
                            Portada
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleSetAsCover(idx)}
                            title="Poner como foto portada"
                            className="absolute bottom-1 left-1 px-1.5 py-0.5 text-[9px] font-medium bg-white/90 text-stone-800 border border-stone-200 rounded flex items-center gap-0.5 hover:bg-white cursor-pointer"
                          >
                            <Star className="w-2.5 h-2.5 text-[#B5446E]" />
                            <span>Portada</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Pricing, Cost & Inventory */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Valor al Público *
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={price}
                  onChange={(e) => setPrice(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Valor Unitario (Compra)
                </label>
                <input
                  type="number"
                  min={0}
                  value={cost}
                  onChange={(e) => setCost(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Stock Actual
                </label>
                <input
                  type="number"
                  min={0}
                  value={stock}
                  onChange={(e) => setStock(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Alerta Stock Mín.
                </label>
                <input
                  type="number"
                  min={0}
                  value={minStock}
                  onChange={(e) => setMinStock(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-lg tabular-nums"
                />
              </div>
            </div>

            <div className="p-3.5 bg-stone-50 border border-stone-200 rounded-lg space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-stone-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={promoActive}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setPromoActive(next);
                      if (next && (!compareAtPrice || compareAtPrice <= price)) {
                        setCompareAtPrice(Math.round(price * 1.2));
                      }
                      if (next && !promoTrigger.trim()) {
                        setPromoTrigger('Oferta por tiempo limitado');
                      }
                    }}
                    className="rounded border-stone-300"
                  />
                  <span>Activar oferta y gatillo mental en el catálogo</span>
                </label>
                {promoDiscountPct > 0 && (
                  <span className="px-2 py-0.5 text-[11px] font-semibold bg-[#B5446E] text-white rounded">
                    -{promoDiscountPct}% automático
                  </span>
                )}
              </div>

              {promoActive && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-[11px] font-medium text-stone-700 mb-1">
                      Precio anterior (tachado)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={compareAtPrice}
                      onChange={(e) => setCompareAtPrice(Number(e.target.value))}
                      className="w-full px-3 py-1.5 text-sm bg-white border border-stone-300 rounded-lg tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-stone-700 mb-1">
                      Gatillo mental / Etiqueta
                    </label>
                    <input
                      type="text"
                      maxLength={60}
                      value={promoTrigger}
                      onChange={(e) => setPromoTrigger(e.target.value)}
                      placeholder="Ej. Más vendido · Últimas unidades"
                      className="w-full px-3 py-1.5 text-sm bg-white border border-stone-300 rounded-lg"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-[#FDF2F6] border border-stone-200 rounded-lg text-xs">
              <span>
                Ganancia estimada por unidad:{' '}
                <strong className="text-emerald-800 tabular-nums">
                  {formatCurrency(marginValue, storeConfig.currency)} ({marginPct}%)
                </strong>
              </span>
              <label className="inline-flex items-center gap-2 font-medium text-stone-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="rounded border-stone-300"
                />
                <span>Visible en catálogo público</span>
              </label>
            </div>

            {errorMsg && (
              <div className="flex items-center justify-between gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                <span>{errorMsg}</span>
                {errorMsg.includes('Reconecta') && (
                  <button
                    type="button"
                    onClick={() => void onReconnectGoogle()}
                    className="underline font-medium shrink-0 cursor-pointer"
                  >
                    Reconectar Google
                  </button>
                )}
              </div>
            )}

            <div className="pt-2 flex items-center justify-end gap-3 border-t border-stone-200">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium text-stone-700 bg-white border border-stone-300 rounded-lg hover:bg-stone-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving || uploadingToDrive}
                className="px-5 py-2 text-sm font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Guardando...' : 'Guardar Producto'}
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Explicit Confirmation Modal before uploading to Google Drive */}
      <ConfirmActionModal
        open={pendingUploadFiles.length > 0 && !awaitingWorkspaceForFile}
        title={
          pendingUploadFiles.length > 1
            ? `Subir ${pendingUploadFiles.length} fotos a Google Drive`
            : 'Subir fotografía a Google Drive'
        }
        description="Esta acción subirá las imágenes seleccionadas a tu carpeta de Google Drive y las agregará al álbum de este producto."
        details={[
          ...pendingUploadFiles.map((f) => `Archivo: ${f.name}`),
          `Carpeta destino: ${workspaceConfig.driveFolderName || 'Lirios Fragancia & Accesorios - Fotos Catálogo'}`,
        ]}
        confirmLabel={uploadingToDrive ? uploadProgressText || 'Subiendo...' : 'Subir a Google Drive'}
        loading={uploadingToDrive}
        onConfirm={handleConfirmDriveUpload}
        onCancel={() => {
          setPendingUploadFiles([]);
          setAwaitingWorkspaceForFile(false);
        }}
      />

      {/* Google Drive Image Picker Modal */}
      {drivePickerOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-950/55 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-stone-200 rounded-xl max-w-2xl w-full max-h-[82vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-display font-semibold text-stone-900">
                  Agregar fotos desde Google Drive
                </h3>
                <p className="text-xs text-stone-500">
                  Toca una o varias fotos para sumarlas al álbum ({galleryUrls.length}/{MAX_ALBUM_PHOTOS})
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDrivePickerOpen(false)}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-stone-900 rounded-lg hover:bg-stone-800 cursor-pointer"
                >
                  Listo
                </button>
              </div>
            </div>

            <div className="p-6 overflow-y-auto">
              {loadingDrive ? (
                <p className="text-sm text-stone-600 py-8 text-center">
                  Cargando imágenes de tu Google Drive...
                </p>
              ) : driveImages.length === 0 ? (
                <p className="text-sm text-stone-600 py-8 text-center">
                  No se encontraron imágenes recientes en tu Google Drive.
                </p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                  {driveImages.map((file) => {
                    const url = `https://drive.google.com/thumbnail?id=${file.id}&sz=w1000`;
                    const isAdded = galleryUrls.includes(url);
                    return (
                      <button
                        key={file.id}
                        type="button"
                        onClick={() => {
                          if (isAdded) {
                            setGalleryUrls((prev) => prev.filter((u) => u !== url));
                          } else if (galleryUrls.length < MAX_ALBUM_PHOTOS) {
                            appendUrlsToAlbum([url]);
                            if (!driveFileId) setDriveFileId(file.id);
                          }
                        }}
                        className={`relative border rounded-lg overflow-hidden text-left transition-colors cursor-pointer ${
                          isAdded
                            ? 'border-[#B5446E] ring-2 ring-[#B5446E]/30'
                            : 'border-stone-200 hover:border-stone-900'
                        }`}
                      >
                        <div className="aspect-[4/3] bg-[#FDF2F6]">
                          <ProductImage src={file.thumbnailLink || url} alt={file.name} />
                        </div>
                        {isAdded && (
                          <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#B5446E] text-white flex items-center justify-center shadow">
                            <Check className="w-3.5 h-3.5" />
                          </span>
                        )}
                        <p className="p-2 text-xs text-stone-700 truncate">{file.name}</p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
