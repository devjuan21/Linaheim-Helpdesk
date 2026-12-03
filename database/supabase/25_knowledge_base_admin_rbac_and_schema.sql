-- =============================================================================
-- Linaheim IT Helpdesk - Database Migration 25:
-- Knowledge Base Schema Assurance, Admin + Super Admin RBAC, and Schema Cache Reload
-- File: database/supabase/25_knowledge_base_admin_rbac_and_schema.sql
--
-- OBJECTIVES:
--   1. Ensure public.knowledge_base_articles exists idempotently without
--      dropping, truncating, or overwriting any existing records.
--   2. Configure RLS policies:
--      - Super Admin: Full CRUD (SELECT all, INSERT, UPDATE, DELETE).
--      - Admin: Authorized management (SELECT all, INSERT, UPDATE/publish/unpublish).
--      - IT Support, End User, anon: Read published articles only.
--   3. Preserve existing timestamp/published_at trigger.
--   4. Seed initial guides ONLY if not already present (ON CONFLICT DO NOTHING).
--   5. Reload PostgREST schema cache (NOTIFY pgrst, 'reload schema').
-- =============================================================================

BEGIN;

-- 1. Ensure Table Exists (Non-destructive)
CREATE TABLE IF NOT EXISTS public.knowledge_base_articles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(255) NOT NULL,
    category VARCHAR(100) NOT NULL,
    subcategory VARCHAR(150),
    summary TEXT,
    content TEXT NOT NULL,
    steps JSONB NOT NULL DEFAULT '[]'::jsonb,
    attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
    status VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
    estimated_time VARCHAR(50) DEFAULT '3-5 mins',
    author_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    author_name VARCHAR(150),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    published_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_kb_articles_status ON public.knowledge_base_articles(status);
CREATE INDEX IF NOT EXISTS idx_kb_articles_category ON public.knowledge_base_articles(category);
CREATE INDEX IF NOT EXISTS idx_kb_articles_created_at ON public.knowledge_base_articles(created_at DESC);

GRANT SELECT ON public.knowledge_base_articles TO authenticated, anon;
GRANT INSERT, UPDATE, DELETE ON public.knowledge_base_articles TO authenticated;

-- 2. Enable & Update RLS Policies (Super Admin + Admin management; IT Support & End User read published)
ALTER TABLE public.knowledge_base_articles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "kb_articles_select_policy" ON public.knowledge_base_articles;
DROP POLICY IF EXISTS "kb_articles_insert_super_admin" ON public.knowledge_base_articles;
DROP POLICY IF EXISTS "kb_articles_update_super_admin" ON public.knowledge_base_articles;
DROP POLICY IF EXISTS "kb_articles_delete_super_admin" ON public.knowledge_base_articles;
DROP POLICY IF EXISTS "kb_articles_insert_admin_or_super_admin" ON public.knowledge_base_articles;
DROP POLICY IF EXISTS "kb_articles_update_admin_or_super_admin" ON public.knowledge_base_articles;

CREATE POLICY "kb_articles_select_policy"
ON public.knowledge_base_articles FOR SELECT
TO authenticated, anon
USING (
    status = 'published'
    OR public.current_user_role() IN ('super_admin', 'admin')
);

CREATE POLICY "kb_articles_insert_admin_or_super_admin"
ON public.knowledge_base_articles FOR INSERT
TO authenticated
WITH CHECK (
    public.current_user_role() IN ('super_admin', 'admin')
);

CREATE POLICY "kb_articles_update_admin_or_super_admin"
ON public.knowledge_base_articles FOR UPDATE
TO authenticated
USING (
    public.current_user_role() IN ('super_admin', 'admin')
)
WITH CHECK (
    public.current_user_role() IN ('super_admin', 'admin')
);

CREATE POLICY "kb_articles_delete_super_admin"
ON public.knowledge_base_articles FOR DELETE
TO authenticated
USING (
    public.current_user_role() = 'super_admin'
);

-- 3. Timestamp & Publication Trigger
CREATE OR REPLACE FUNCTION public.fn_knowledge_base_articles_timestamp()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at := NOW();
    IF NEW.status = 'published' AND (OLD IS NULL OR OLD.status IS DISTINCT FROM 'published' OR OLD.published_at IS NULL) THEN
        NEW.published_at := COALESCE(NEW.published_at, NOW());
    ELSIF NEW.status = 'draft' AND (OLD IS NOT NULL AND OLD.status = 'published') THEN
        NEW.published_at := NULL;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tr_kb_articles_timestamp ON public.knowledge_base_articles;
CREATE TRIGGER tr_kb_articles_timestamp
BEFORE UPDATE OR INSERT ON public.knowledge_base_articles
FOR EACH ROW EXECUTE FUNCTION public.fn_knowledge_base_articles_timestamp();

-- 4. Preserve / Seed Initial Published Troubleshooting Guides ONLY if missing
INSERT INTO public.knowledge_base_articles (
    id, title, category, subcategory, summary, content, steps, status, estimated_time, author_name, published_at
) VALUES
(
    '11111111-1111-4111-8111-111111111101',
    $$Computer Won't Turn On$$,
    'Hardware',
    'Power Issue',
    'Diagnose power supply, charging cables, adapter indicators, and hardware power reset procedures.',
    'Step-by-step corporate hardware diagnostic guide for resolving unresponsive laptops and desktop workstations.',
    $kb$[
        {"title": "Check Power Cables & Outlet", "instruction": "Ensure the power cable is firmly plugged into both the wall socket and the computer or docking station. Test the outlet with another device.", "tip": "Check if the surge protector or power strip switch is turned on."},
        {"title": "Verify Charger & Adapter Light", "instruction": "Inspect the AC power adapter brick and charging port for any physical damage, loose connectors, or indicator LEDs.", "tip": "A blinking or unlit adapter LED often indicates a faulty power adapter."},
        {"title": "Perform a Hard Power Reset", "instruction": "Unplug all external peripherals and power cables. Press and hold the power button continuously for 15-20 seconds to drain residual capacitor charge.", "tip": "Reconnect only the power cord before testing the power button again."},
        {"title": "Remove External Accessories", "instruction": "Disconnect USB drives, external monitors, and docking stations, then attempt to boot the computer directly.", "tip": "Faulty USB peripherals can sometimes prevent POST startup."}
    ]$kb$::jsonb,
    'published',
    '3-5 mins',
    'Super Admin',
    NOW()
),
(
    '11111111-1111-4111-8111-111111111102',
    'Monitor Display or Screen Flickering',
    'Hardware',
    'Monitor Issue',
    'Troubleshoot blank screens, display flickering, cable connections, and secondary monitor detection.',
    'Comprehensive troubleshooting workflow for blank displays, HDMI/DisplayPort drops, and Windows display configuration.',
    $kb$[
        {"title": "Confirm Monitor Power", "instruction": "Verify the monitor power button is switched on and check the front status light (amber usually means standby/no signal, white/blue means active).", "tip": "Try pressing a keyboard key or moving the mouse to wake the display."},
        {"title": "Reseat Video Cables", "instruction": "Firmly unplug and reconnect the HDMI, DisplayPort, or USB-C video cable on both the computer and the back of the monitor.", "tip": "Check that the monitor input source matches the cable port (e.g., HDMI 1 vs DP)."},
        {"title": "Check Windows Display Settings", "instruction": "Press Windows Key + P on your keyboard and select Extend or Duplicate to ensure the external display output is enabled.", "tip": "Avoid \"PC screen only\" if trying to use an external monitor."},
        {"title": "Test Another Port or Cable", "instruction": "If the screen continues flickering, test with a spare video cable or connect directly to the laptop bypassing any hub.", "tip": "Loose docking station connections are a common cause of intermittent flickering."}
    ]$kb$::jsonb,
    'published',
    '3-4 mins',
    'Super Admin',
    NOW()
),
(
    '11111111-1111-4111-8111-111111111103',
    'Application Frozen or Not Responding',
    'Software',
    'Application Not Responding',
    'Safely terminate unresponsive applications, clear temporary locks, and restart cleanly.',
    'Guide for safely terminating frozen Windows desktop applications and restoring workspace stability.',
    $kb$[
        {"title": "Wait 30-60 Seconds", "instruction": "Heavy file saves or network queries can briefly freeze a window. Wait briefly to see if the application recovers.", "tip": "Avoid clicking repeatedly while the spinning cursor is active."},
        {"title": "Use Task Manager to End Task", "instruction": "Press Ctrl + Shift + Esc to open Task Manager. Locate the frozen app, right-click it, and select End Task.", "tip": "If prompted, check unsaved document recovery features upon relaunch."},
        {"title": "Check for Pending Updates", "instruction": "Reopen the application and verify whether a pending software update or patch is waiting in your system tray.", "tip": "Restarting your PC clears background memory leaks."}
    ]$kb$::jsonb,
    'published',
    '2-3 mins',
    'Super Admin',
    NOW()
),
(
    '11111111-1111-4111-8111-111111111104',
    'No Internet or Wi-Fi Connection',
    'Network/Internet',
    'Wi-Fi Connection',
    'Diagnose Wi-Fi adapter drops, corporate network access, and IP configuration resets.',
    'Step-by-step corporate Wi-Fi and Ethernet connectivity diagnostic checklist.',
    $kb$[
        {"title": "Check Airplane Mode & Wi-Fi Toggle", "instruction": "Click the network icon on the bottom-right taskbar and verify that Wi-Fi is turned On and Airplane Mode is Off.", "tip": "Check physical Wi-Fi switches on the side of older laptops."},
        {"title": "Reconnect to Corporate SSID", "instruction": "Disconnect from the current Wi-Fi network, wait 10 seconds, and reconnect to the authorized Linaheim corporate wireless network.", "tip": "Ensure you are not accidentally connected to a guest network."},
        {"title": "Check Ethernet Cable (Desktop)", "instruction": "For wired connections, verify the Ethernet cable is clicked securely into the PC and wall jack with a blinking link light.", "tip": "Try restarting your desktop if the link light is solid orange."},
        {"title": "Run Network Reset / Troubleshooter", "instruction": "Right-click the network icon in the taskbar and click Diagnose network problems to refresh your local IP configuration.", "tip": "Note any specific DNS or Gateway errors to include in a ticket."}
    ]$kb$::jsonb,
    'published',
    '3-5 mins',
    'Super Admin',
    NOW()
),
(
    '11111111-1111-4111-8111-111111111105',
    'Outlook Cannot Send or Receive Emails',
    'Email/Outlook',
    'Cannot Send Email',
    'Fix Outbox delivery stalls, offline Exchange modes, and mailbox synchronization errors.',
    'Troubleshooting steps for stuck outgoing emails, Exchange connectivity flags, and add-in isolation.',
    $kb$[
        {"title": "Check Work Offline Toggle", "instruction": "Open Outlook, select the Send / Receive tab at the top, and make sure \"Work Offline\" is NOT highlighted.", "tip": "Look at the bottom status bar and confirm it says \"Connected to Microsoft Exchange\"."},
        {"title": "Check Outbox for Large Attachments", "instruction": "Navigate to your Outbox folder. If an email with a large attachment (>25MB) is stuck, move it to Drafts and try sending a test message.", "tip": "Use corporate cloud storage links for files larger than 20MB."},
        {"title": "Verify Outlook Web Access (OWA)", "instruction": "Open a browser and sign in to Outlook on the web to confirm whether the issue is local to the desktop app or account-wide.", "tip": "If webmail works, restarting Outlook in Safe Mode often clears add-in conflicts."},
        {"title": "Restart Outlook Completely", "instruction": "Close Outlook, open Task Manager (Ctrl + Shift + Esc) to ensure OUTLOOK.EXE is not running in the background, then reopen.", "tip": "Wait 1-2 minutes for folders to synchronize."}
    ]$kb$::jsonb,
    'published',
    '3-4 mins',
    'Super Admin',
    NOW()
),
(
    '11111111-1111-4111-8111-111111111106',
    'Password or Account Locked Out',
    'Account/Access',
    'Account Locked',
    'Guidelines for Active Directory lockout timeouts, credential caching, and authentication.',
    'Self-service troubleshooting steps for account lockouts, Caps Lock verification, and cached credential issues.',
    $kb$[
        {"title": "Verify Caps Lock & Keyboard Layout", "instruction": "Ensure Caps Lock is off and your keyboard language (e.g., EN-US) has not switched unexpectedly before typing your password.", "tip": "Use the eye icon on the login field to verify characters."},
        {"title": "Wait 15 Minutes for Auto-Unlock", "instruction": "Multiple failed attempts trigger an automatic 15-minute security lockout. Wait 15 minutes before attempting to sign in again.", "tip": "Repeated attempts reset the lockout timer."},
        {"title": "Check Mobile Devices for Old Passwords", "instruction": "If you recently changed your password, update it on your phone email app or corporate Wi-Fi profile so it does not keep retrying old credentials.", "tip": "Outdated cached credentials on mobile devices are the #1 cause of repeat lockouts."},
        {"title": "Submit Password Change Request", "instruction": "If your account remains inaccessible or you forgot your password, click Request Password Change or submit a support ticket.", "tip": "Admins and Super Admins can assist with verification and reset."}
    ]$kb$::jsonb,
    'published',
    '2-4 mins',
    'Super Admin',
    NOW()
),
(
    '11111111-1111-4111-8111-111111111107',
    'Printer Offline or Not Responding',
    'Printer',
    'Printer Offline',
    'Resolve print spooler queue jams, offline driver statuses, and network printer detection.',
    'Diagnostic steps for network/USB printer offline status, queue clearing, and spooler restart.',
    $kb$[
        {"title": "Check Printer Power & Screen", "instruction": "Walk up to the printer and ensure it is powered on, awake, and not displaying a Paper Jam, Low Toner, or Door Open error on its screen.", "tip": "Check that paper trays are pushed in completely."},
        {"title": "Verify Printer Connection & Queue", "instruction": "Open Windows Settings -> Bluetooth & devices -> Printers & scanners, click your printer, and open the print queue to cancel stuck documents.", "tip": "Make sure \"Use Printer Offline\" is unchecked in the queue menu."},
        {"title": "Confirm Correct Network Printer", "instruction": "Verify you are printing to the right department printer and that your PC is connected to the corporate Wi-Fi/LAN.", "tip": "Guest Wi-Fi networks cannot reach internal office printers."},
        {"title": "Restart Print Spooler or PC", "instruction": "Cancel pending print jobs, wait 15 seconds, or reboot your workstation to reset the Windows Print Spooler service.", "tip": "Re-send a 1-page test print after rebooting."}
    ]$kb$::jsonb,
    'published',
    '3-5 mins',
    'Super Admin',
    NOW()
),
(
    '11111111-1111-4111-8111-111111111108',
    'Slow System Performance & High Memory',
    'System/Application',
    'System Performance',
    'Identify CPU spikes, resource-heavy background processes, and disk utilization.',
    'Workstation optimization steps for resolving sluggish performance, browser memory leaks, and disk storage alerts.',
    $kb$[
        {"title": "Close Unused Browser Tabs & Apps", "instruction": "Multiple heavy browser tabs, video calls, and spreadsheets consume significant RAM. Close applications you are not actively using.", "tip": "Restarting Chrome or Edge frees orphaned tab memory."},
        {"title": "Inspect Task Manager Usage", "instruction": "Press Ctrl + Shift + Esc and sort by CPU or Memory to identify if a specific process is consuming 80%+ resources.", "tip": "Take a screenshot if an unfamiliar corporate agent is spiking CPU."},
        {"title": "Check Available Disk Space", "instruction": "Open File Explorer and check your C: drive. Windows requires at least 10-15% free disk space for smooth virtual memory operations.", "tip": "Empty your Recycle Bin and clean up old Downloads."},
        {"title": "Perform a Full System Restart", "instruction": "Click Start -> Power -> Restart (not Shut Down, which uses Fast Startup) to clear memory caches and apply pending updates.", "tip": "Restarting at least twice a week prevents performance degradation."}
    ]$kb$::jsonb,
    'published',
    '3-5 mins',
    'Super Admin',
    NOW()
),
(
    '11111111-1111-4111-8111-111111111109',
    'General Peripheral & Audio Device Issues',
    'Other',
    'General IT Issue',
    'Basic diagnostics for wireless mice, headsets, keyboards, and audio input/output settings.',
    'Standard diagnostic steps for USB peripherals, Bluetooth pairing, and audio input/output routing.',
    $kb$[
        {"title": "Check Batteries & Power Switch", "instruction": "For wireless mice or keyboards, verify fresh batteries are installed and the tiny underside power switch is set to On.", "tip": "Look for the optical sensor light on the bottom of the mouse."},
        {"title": "Test Another USB Port", "instruction": "Unplug the USB receiver or headset and plug it directly into a different USB port on your computer.", "tip": "Avoid passive unpowered USB hubs for audio headsets."},
        {"title": "Verify Windows Sound Output/Input", "instruction": "Click the speaker icon on the taskbar and confirm your headset is selected as both the Playback Output and Microphone Input.", "tip": "Check physical inline mute buttons on headset cords."}
    ]$kb$::jsonb,
    'published',
    '2-4 mins',
    'Super Admin',
    NOW()
)
ON CONFLICT (id) DO NOTHING;

-- 5. Refresh PostgREST Schema Cache
NOTIFY pgrst, 'reload schema';

COMMIT;
