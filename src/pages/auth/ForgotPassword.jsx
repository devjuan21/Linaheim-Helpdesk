import React from 'react';
import LinaheimLogo from '../../components/ui/LinaheimLogo';
import ChangePasswordRequestWizard from '../../components/tickets/ChangePasswordRequestWizard';
import { useAuth } from '../../context/useAuth';
import { useHelpdesk } from '../../context/useHelpdesk';

export default function ForgotPassword() {
  const { profile } = useAuth();
  const { addTicket, refreshUserTickets } = useHelpdesk();

  const handleTicketCreated = (result) => {
    if (result?.ticket && addTicket) {
      addTicket(result.ticket);
    }
    if (refreshUserTickets) {
      refreshUserTickets();
    }
  };

  return (
    <main className="min-h-screen bg-[#f9fafb] flex items-center justify-center p-4 sm:p-6 lg:p-8">
      <div className="w-full max-w-[560px] mx-auto animate-in fade-in zoom-in-95 duration-150">
        <section
          className="bg-white rounded-[8px] shadow-[0_4px_20px_rgba(0,0,0,0.06)] border border-gray-200 p-6 sm:p-10"
          aria-labelledby="forgot-password-heading"
        >
          {/* Brand Header */}
          <div className="flex justify-center mb-4">
            <LinaheimLogo imgSize="w-11 h-11" />
          </div>

          {/* Title & Navigation */}
          <div className="text-center mb-6">
            <h1
              id="forgot-password-heading"
              className="text-2xl font-bold text-[#c1121f] tracking-tight"
            >
              Request Password Change
            </h1>
            <p className="text-xs text-gray-500 mt-1">
              Complete the guided steps below to submit a password-change request ticket.
            </p>
          </div>

          <ChangePasswordRequestWizard
            initialProfile={profile}
            requestSource="Forgot Password Page"
            storageKey="linaheim_forgot_password_wizard"
            onTicketCreated={handleTicketCreated}
            cancelHref="/login"
            cancelLabel="Cancel / Return to Login"
          />
        </section>

        {/* Footer info */}
        <footer className="mt-5 text-center text-xs text-gray-500">
          <span>Linaheim IT Helpdesk</span>
        </footer>
      </div>
    </main>
  );
}
