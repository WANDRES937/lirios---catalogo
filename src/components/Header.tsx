import { ShoppingBag, LogOut, PackageCheck } from 'lucide-react';

export type AppMode = 'storefront' | 'owner';

interface HeaderProps {
  storeName: string;
  mode: AppMode;
  cartCount: number;
  isOwnerSignedIn: boolean;
  hideOwnerAccess?: boolean;
  pendingOrdersCount?: number;
  onSelectCategory?: (category: 'Todos' | 'Perfumes' | 'Accesorios') => void;
  onNavigateMode: (mode: AppMode) => void;
  onOpenTracking?: () => void;
  onOpenCart: () => void;
  onLogout: () => void;
}

export function Header({
  storeName,
  mode,
  cartCount,
  isOwnerSignedIn,
  hideOwnerAccess = false,
  pendingOrdersCount = 0,
  onSelectCategory,
  onNavigateMode,
  onOpenTracking,
  onOpenCart,
  onLogout,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 bg-[#FFFDFD]/95 backdrop-blur-sm border-b border-stone-200/90">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3 sm:gap-8">
        {/* Zone 1: Single-element brand wordmark */}
        <button
          type="button"
          onClick={() => onNavigateMode('storefront')}
          className="text-lg sm:text-2xl font-display font-semibold tracking-tight text-stone-900 truncate cursor-pointer text-left min-w-0"
        >
          {storeName}
        </button>

        {/* Zone 2: Concise single-line navigation links */}
        <nav
          aria-label="Navegación principal"
          className="hidden md:flex items-center gap-5 text-sm font-medium text-stone-600"
        >
          <button
            type="button"
            onClick={() => {
              onNavigateMode('storefront');
              onSelectCategory?.('Todos');
            }}
            className={`hover:text-stone-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'storefront' ? 'text-stone-900 underline underline-offset-4' : ''
            }`}
          >
            Catálogo
          </button>
          <button
            type="button"
            onClick={() => {
              onNavigateMode('storefront');
              onSelectCategory?.('Perfumes');
            }}
            className="hover:text-stone-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Perfumes
          </button>
          <button
            type="button"
            onClick={() => {
              onNavigateMode('storefront');
              onSelectCategory?.('Accesorios');
            }}
            className="hover:text-stone-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Accesorios
          </button>
          {onOpenTracking && (
            <button
              type="button"
              onClick={() => {
                onNavigateMode('storefront');
                onOpenTracking();
              }}
              className="inline-flex items-center gap-1.5 text-[#99345A] hover:text-stone-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer font-semibold"
            >
              <PackageCheck className="w-3.5 h-3.5" />
              <span>Seguir pedido</span>
            </button>
          )}
          {!hideOwnerAccess && (
            <button
              type="button"
              onClick={() => onNavigateMode('owner')}
              className={`inline-flex items-center gap-1.5 hover:text-stone-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'owner' ? 'text-stone-900 underline underline-offset-4' : ''
              }`}
            >
              <span>{isOwnerSignedIn ? 'Panel Dueño' : 'Acceso Dueño'}</span>
              {isOwnerSignedIn && pendingOrdersCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 text-[11px] font-semibold bg-[#B5446E] text-white rounded-md tabular-nums">
                  {pendingOrdersCount}
                </span>
              )}
            </button>
          )}
        </nav>

        {/* Zone 3: 1 Primary Action */}
        <div className="flex items-center gap-3 shrink-0">
          {mode === 'owner' && isOwnerSignedIn ? (
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-lg hover:bg-stone-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Cerrar sesión</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenCart}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#B5446E] rounded-lg hover:bg-[#99345A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span className="tabular-nums">Bolsa ({cartCount})</span>
            </button>
          )}
        </div>
      </div>

      {/* Mobile quick nav row */}
      <div className="md:hidden border-t border-stone-200/70 px-4 py-2 flex items-center justify-between gap-4 overflow-x-auto text-xs font-medium text-stone-600">
        <button
          type="button"
          onClick={() => {
            onNavigateMode('storefront');
            onSelectCategory?.('Todos');
          }}
          className="whitespace-nowrap shrink-0 hover:text-stone-900 cursor-pointer"
        >
          Catálogo
        </button>
        <button
          type="button"
          onClick={() => {
            onNavigateMode('storefront');
            onSelectCategory?.('Perfumes');
          }}
          className="whitespace-nowrap shrink-0 hover:text-stone-900 cursor-pointer"
        >
          Perfumes
        </button>
        <button
          type="button"
          onClick={() => {
            onNavigateMode('storefront');
            onSelectCategory?.('Accesorios');
          }}
          className="whitespace-nowrap shrink-0 hover:text-stone-900 cursor-pointer"
        >
          Accesorios
        </button>
        {onOpenTracking && (
          <button
            type="button"
            onClick={() => {
              onNavigateMode('storefront');
              onOpenTracking();
            }}
            className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 text-[#99345A] font-semibold hover:text-stone-900 cursor-pointer"
          >
            <PackageCheck className="w-3.5 h-3.5" />
            <span>Seguir pedido</span>
          </button>
        )}
        {!hideOwnerAccess && (
          <button
            type="button"
            onClick={() => onNavigateMode('owner')}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 text-[#B5446E] hover:text-stone-900 cursor-pointer"
          >
            <span>{isOwnerSignedIn ? 'Panel Dueño' : 'Acceso Dueño'}</span>
            {isOwnerSignedIn && pendingOrdersCount > 0 && (
              <span className="inline-flex items-center justify-center min-w-[1.1rem] h-4 px-1 text-[10px] font-semibold bg-[#B5446E] text-white rounded tabular-nums">
                {pendingOrdersCount}
              </span>
            )}
          </button>
        )}
      </div>
    </header>
  );
}
