'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Info, LogIn, LogOut, Mail, ShieldCheck, User as UserIcon } from 'lucide-react';
import { useAuth } from '@/lib/auth/store';
import { isAdmin } from '@/lib/auth/editor';

/**
 * The header affordance for the account.
 *
 * A guest sees a plain "Sign in" button. It never opens a dialog by itself -
 * the reading experience is not interrupted, and the choice to sign in is
 * always the reader's.
 */
export function AccountButton({ iconOnly = false }: { iconOnly?: boolean }) {
  const { user, status, openAuth, signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onClick = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  if (status === 'loading') {
    return <span className="account-btn account-btn-ghost" aria-hidden="true" />;
  }

  if (!user) {
    return (
      <div className="account-wrap" ref={wrapRef}>
        <button
          type="button"
          className={`account-btn ${iconOnly ? 'account-btn-icononly' : ''}`}
          onClick={() => setMenuOpen((v) => !v)}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title="Account, About & Connect"
          data-tour-target="account"
        >
          <LogIn size={14} />
          {!iconOnly && <span>Sign in</span>}
        </button>

        {menuOpen && (
          <div className="account-menu" role="menu">
            <button
              type="button"
              role="menuitem"
              className="account-menu-item"
              onClick={() => {
                setMenuOpen(false);
                openAuth();
              }}
            >
              <LogIn size={14} />
              <span>Sign in / Create account</span>
            </button>
            <Link
              href="/about"
              role="menuitem"
              className="account-menu-item"
              onClick={() => setMenuOpen(false)}
            >
              <Info size={14} />
              <span>About NeuBench</span>
            </Link>
            <Link
              href="/connect"
              role="menuitem"
              className="account-menu-item"
              onClick={() => setMenuOpen(false)}
            >
              <Mail size={14} />
              <span>Feedback &amp; Connect</span>
            </Link>
          </div>
        )}
      </div>
    );
  }

  const label = user.email ?? 'Account';
  const displayName =
    user.user_metadata?.full_name ||
    user.user_metadata?.name ||
    user.email?.split('@')[0] ||
    'Account';
  const emailVerified =
    user.user_metadata?.neubench_email_verified === true || Boolean(user.email_confirmed_at);
  const userIsAdmin = isAdmin(user);

  return (
    <div className="account-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`account-btn account-btn-user ${userIsAdmin ? 'account-btn-admin-user' : ''} ${iconOnly ? 'account-btn-icononly' : ''}`}
        onClick={() => setMenuOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        title={label}
        data-tour-target="account"
      >
        <UserIcon size={14} />
        {!iconOnly && <span className="account-email">{displayName}</span>}
      </button>

      {menuOpen && (
        <div className="account-menu" role="menu">
          <div className="account-menu-head">
            <span className="account-menu-label">Signed in as</span>
            <span className="account-menu-email">{label}</span>
            <div className="account-badge-row">
              <span
                className={`account-verify-status ${emailVerified ? 'is-verified' : 'is-unverified'}`}
              >
                {emailVerified ? 'Email verified' : 'Email not verified'}
              </span>
              {userIsAdmin && (
                <span className="account-admin-badge" title="Administrator Privileges">
                  <ShieldCheck size={10} />
                  Admin
                </span>
              )}
            </div>
          </div>

          <Link
            href="/about"
            role="menuitem"
            className="account-menu-item"
            onClick={() => setMenuOpen(false)}
          >
            <Info size={14} />
            <span>About NeuBench</span>
          </Link>

          <Link
            href="/connect"
            role="menuitem"
            className="account-menu-item"
            onClick={() => setMenuOpen(false)}
          >
            <Mail size={14} />
            <span>Feedback &amp; Connect</span>
          </Link>

          {userIsAdmin && (
            <Link
              href="/admin"
              role="menuitem"
              className="account-menu-item account-menu-admin-link"
              onClick={() => setMenuOpen(false)}
            >
              <ShieldCheck size={14} className="account-admin-item-icon" />
              <span>Admin Console</span>
              <span className="account-admin-tag">Command Center</span>
            </Link>
          )}

          <button
            type="button"
            role="menuitem"
            className="account-menu-item account-menu-logout"
            onClick={async () => {
              setMenuOpen(false);
              await signOut();
            }}
          >
            <LogOut size={14} />
            <span>Sign out</span>
          </button>
        </div>
      )}
    </div>
  );
}
