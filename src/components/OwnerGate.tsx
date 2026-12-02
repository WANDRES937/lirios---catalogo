import { useState } from 'react';
import type { User } from 'firebase/auth';
import { Lock } from 'lucide-react';
import { ADMIN_EMAIL, clearSavedOwnerEmail, getSavedOwnerEmail } from '../lib/firebase';

interface OwnerGateProps {
  user: User | null;
  isAdminUser: boolean;
  hasWorkspaceToken: boolean;
  isLoggingIn: boolean;
  authError: string | null;
  pendingCloseCode: string | null;
  onLogin: (forceAccountSelect?: boolean) => void;
  onLoginWithWorkspace: (forceAccountSelect?: boolean) => void;
  onLogout: () => void;
  onBackToCatalog: () => void;
}

export function OwnerGate({
  user,
  isAdminUser,
  hasWorkspaceToken,
  isLoggingIn,
  authError,
  pendingCloseCode,
  onLogin,
  onLoginWithWorkspace,
  onLogout,
  onBackToCatalog,
}: OwnerGateProps) {
  const wrongAccount = user && !isAdminUser;
  const [savedEmail, setSavedEmail] = useState<string>(() => getSavedOwnerEmail() || ADMIN_EMAIL);

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center px-4 py-12">
      <div className="max-w-md w-full bg-white border border-stone-200 rounded-xl p-8 space-y-6">
        <div className="space-y-2">
          <div className="w-10 h-10 rounded-lg bg-[#FDF2F6] border border-stone-200 flex items-center justify-center text-[#B5446E]">
            <Lock className="w-5 h-5" />
          </div>
          <h1 className="text-2xl font-display font-semibold text-stone-900">
            Acceso Exclusivo del Dueño
          </h1>
          <p className="text-sm text-stone-600 leading-relaxed">
            {pendingCloseCode
              ? `Inicia sesión con tu cuenta de Google para cerrar la venta ${pendingCloseCode}, descontar inventario y sincronizar con Google Sheets.`
              : 'Gestiona pedidos de WhatsApp, edita precios y fotos, controla el inventario y revisa la contabilidad.'}
          </p>
        </div>

        {wrongAccount ? (
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg space-y-3">
            <p className="text-xs text-amber-900 leading-relaxed">
              Iniciaste sesión como <strong>{user.email}</strong>, pero este correo aún no está en la lista de dueños autorizados. Inicia con <strong>{ADMIN_EMAIL}</strong> y agrégalo en <strong>Google y Tienda</strong>.
            </p>
            <button
              type="button"
              onClick={onLogout}
              className="px-4 py-2 text-xs font-medium text-stone-800 bg-white border border-stone-300 rounded-lg hover:bg-stone-50 cursor-pointer"
            >
              Cambiar de cuenta de Google
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {user && isAdminUser && !hasWorkspaceToken && (
              <p className="text-xs text-stone-600 bg-[#FDF2F6] border border-stone-200 rounded-lg p-3">
                Tu sesión está activa, pero para operar Google Sheets, Google Drive y Gmail confirma tu acceso con Google Workspace.
              </p>
            )}

            <button
              type="button"
              onClick={() => onLogin(false)}
              disabled={isLoggingIn}
              className="gsi-material-button w-full"
            >
              <div className="gsi-material-button-state" />
              <div className="gsi-material-button-content-wrapper">
                <div className="gsi-material-button-icon">
                  <svg
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 48 48"
                    style={{ display: 'block' }}
                  >
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                    <path fill="none" d="M0 0h48v48H0z" />
                  </svg>
                </div>
                <span className="gsi-material-button-contents truncate">
                  {isLoggingIn
                    ? 'Conectando...'
                    : savedEmail
                      ? `Continuar como ${savedEmail}`
                      : 'Sign in with Google'}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onLoginWithWorkspace(false)}
              disabled={isLoggingIn}
              className="w-full py-2.5 px-4 text-xs font-medium text-stone-700 bg-[#FDF2F6] border border-stone-200 rounded-lg hover:bg-stone-100 transition-colors cursor-pointer"
            >
              Entrar con Google Workspace (Sheets, Drive y Gmail)
            </button>

            <div className="flex items-center justify-between gap-2 text-[11px] text-stone-500 pt-0.5">
              <span>Tu correo queda recordado en este PC o celular.</span>
              <button
                type="button"
                onClick={() => {
                  clearSavedOwnerEmail();
                  setSavedEmail('');
                  onLogin(true);
                }}
                className="text-[#B5446E] hover:underline shrink-0 cursor-pointer"
              >
                Usar otro correo
              </button>
            </div>
          </div>
        )}

        {authError && (
          <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {authError}
          </p>
        )}

        <div className="pt-2 border-t border-stone-100 flex justify-between items-center text-xs">
          <button
            type="button"
            onClick={onBackToCatalog}
            className="text-stone-600 hover:text-stone-900 underline underline-offset-4 cursor-pointer"
          >
            Volver al catálogo público
          </button>
          <span className="text-stone-400">Google Sheets · Drive · Gmail</span>
        </div>
      </div>
    </div>
  );
}
