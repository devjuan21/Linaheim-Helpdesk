-- =============================================================================
-- Linaheim IT Helpdesk - Database Migration 18:
-- Knowledge Base Management for Super Admin
-- File: database/supabase/18_knowledge_base_management.sql
--
-- OBJECTIVES:
--   1. Create public.knowledge_base_articles table to persist IT helpdesk
--      diagnostic workflows, articles, content, and step-by-step instructions.
--   2. Strict Row Level Security (RLS):
--      - Super Admin: Full CRUD (CREATE, READ, UPDATE, DELETE, PUBLISH, UNPUBLISH).
--      - Admin, IT Support, End User, and public: READ ONLY for published articles.
--      - Draft/unpublished articles are completely invisible to non-Super Admins.
--   3. Automatically update updated_at and published_at timestamps via trigger.
--   4. Seed initial core troubleshooting guides so existing KB records are preserved.
-- =============================================================================

BEGIN;

-- 1. Create Knowledge Base Articles Table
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

-- 2. Indexes for efficient filtering and searching
CREATE INDEX IF NOT EXISTS idx_kb_articles_status ON public.knowledge_base_articles(status);
CREATE INDEX IF NOT EXISTS idx_kb_articles_category ON public.knowledge_base_articles(category);
CREATE INDEX IF NOT EXISTS idx_kb_articles_created_at ON public.knowledge_base_articles(created_at DESC);

-- 3. Enable Row Level Security (RLS)
ALTER TABLE public.knowledge_base_articles ENABLE ROW LEVEL SECURITY;

-- Clean up any prior policies
DROP POLICY IF EXISTS "kb_articles_select_policy" ON public.knowledge_base_articles;
DROP POLICY IF EXISTS "kb_articles_insert_super_admin" ON public.knowledge_base_articles;
DROP POLICY IF EXISTS "kb_articles_update_super_admin" ON public.knowledge_base_articles;
DROP POLICY IF EXISTS "kb_articles_delete_super_admin" ON public.knowledge_base_articles;

-- Policy 1: SELECT (Read Access)
-- Super Admin can see ALL articles (published and draft).
-- End Users, IT Support, Admins, and anon can ONLY read published articles.
CREATE POLICY "kb_articles_select_policy"
ON public.knowledge_base_articles FOR SELECT
TO authenticated, anon
USING (
    status = 'published'
    OR public.current_user_role() = 'super_admin'
);

-- Policy 2: INSERT (Create Access)
-- Only Super Admin can create articles.
CREATE POLICY "kb_articles_insert_super_admin"
ON public.knowledge_base_articles FOR INSERT
TO authenticated
WITH CHECK (
    public.current_user_role() = 'super_admin'
);

-- Policy 3: UPDATE (Edit, Publish, Unpublish Access)
-- Only Super Admin can modify articles.
CREATE POLICY "kb_articles_update_super_admin"
ON public.knowledge_base_articles FOR UPDATE
TO authenticated
USING (
    public.current_user_role() = 'super_admin'
)
WITH CHECK (
    public.current_user_role() = 'super_admin'
);

-- Policy 4: DELETE (Destructive Access)
-- Only Super Admin can delete articles.
CREATE POLICY "kb_articles_delete_super_admin"
ON public.knowledge_base_articles FOR DELETE
TO authenticated
USING (
    public.current_user_role() = 'super_admin'
);

-- 4. Timestamp & Publication Trigger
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

-- 5. Seed Initial Published Troubleshooting Guides (Preserve all existing records)
INSERT INTO public.knowledge_base_articles (
    id,
    title,
    category,
    subcategory,
    summary,
    content,
    steps,
    status,
    estimated_time,
    published_at
)
VALUES
(
    '00000000-0000-0000-0000-000000000001'::uuid,
    'Computer Won''t Turn On',
    'Hardware',
    'Computer Won''t Turn On',
    'Diagnose power supply, charging cables, adapter indicators, and hardware power reset procedures.',
    'Systematic diagnosis for computer power delivery issues. Follow the verified hardware checklist before escalating a motherboard replacement ticket.',
    '[
        {"title": "Check Power Cables & Wall Outlet", "instruction": "Ensure the power cable is firmly plugged into both your computer/dock and the electrical socket. If using a power strip or surge protector, verify its power switch is turned on and try plugging directly into the wall outlet.", "tip": "Look for the small charging indicator LED near the charging port or on the AC adapter brick."},
        {"title": "Inspect Power Adapter Indicator Light", "instruction": "Verify whether the LED light on your power brick or laptop chassis is glowing. If the light is blinking, off, or dim, the charger may be faulty or disconnected.", "tip": "If in the office, test using a known-working identical charger from a colleague."},
        {"title": "Disconnect All External Peripherals", "instruction": "Unplug all external USB devices, docking stations, monitors, dongles, and flash drives. Occasionally, a faulty USB accessory can trigger a motherboard power safety shutdown.", "tip": "Attempt to power on the computer with ONLY the power cable connected."},
        {"title": "Perform a Hard Power Cycle Reset", "instruction": "For laptops: Disconnect the charger, press and hold the power button continuously for 25 to 30 seconds, then release. Plug the charger back in and press the power button once normally to boot.", "tip": "This drains residual motherboard capacitance and clears temporary BIOS lockups."}
    ]'::jsonb,
    'published',
    '3-5 mins',
    NOW()
),
(
    '00000000-0000-0000-0000-000000000002'::uuid,
    'Monitor Display or Screen Flickering',
    'Hardware',
    'Monitor Issue',
    'Troubleshoot blank screens, display flickering, cable connections, and secondary monitor detection.',
    'Guidance on resolving secondary display connectivity stalls, dock pass-through flickering, and graphics driver pipeline recovery.',
    '[
        {"title": "Verify Physical Video Cable Connections", "instruction": "Firmly re-seat the HDMI, DisplayPort, or USB-C cable connecting your computer to the monitor. Ensure thumb screws or locking clips are properly engaged.", "tip": "Disconnect both ends of the video cable and plug them back in securely."},
        {"title": "Check Monitor Power & Input Source", "instruction": "Ensure the monitor power button is turned on (power LED should be blue or white, not orange/sleeping). Use the physical buttons on the monitor bezel to cycle input channels to match your cable (e.g., HDMI 1, DP 1).", "tip": "If the power light is amber/orange, the monitor is not receiving a video signal from your computer."},
        {"title": "Wake Graphics Driver Shortcut", "instruction": "On your keyboard, simultaneously press Windows Key + Ctrl + Shift + B. The screen will momentarily flicker and emit a short beep as the display driver resets.", "tip": "This restarts the Windows graphics pipeline without closing your running programs."},
        {"title": "Test Direct Connection Without Docking Station", "instruction": "If you are using a multiport hub or docking station, bypass it and plug the monitor cable directly into your laptop native video port.", "tip": "Docking stations frequently require firmware or power resets."}
    ]'::jsonb,
    'published',
    '3-4 mins',
    NOW()
),
(
    '00000000-0000-0000-0000-000000000003'::uuid,
    'Application Not Responding or Freezing',
    'Software',
    'Application Not Responding',
    'Safely terminate hung programs, clear software cache, and restore application responsiveness.',
    'Step-by-step procedure to resolve application freezes, unlock background file threads, and clear corrupted temporary state.',
    '[
        {"title": "Force Terminate Hung Process via Task Manager", "instruction": "Press Ctrl + Shift + Esc to open Task Manager. Locate the frozen application in the Processes list, select it, and click \"End Task\" in the top bar.", "tip": "Give the system 10 seconds to release file locks before reopening the application."},
        {"title": "Clear Application Cache & Temp Files", "instruction": "If using a web-based corporate application, clear browser cookies and cached images (Ctrl + Shift + Delete), then relaunch the browser in a private/incognito window.", "tip": "Corrupt local browser cache is the leading cause of web portal loading stalls."},
        {"title": "Perform a Clean Computer Restart", "instruction": "Save work in any other open programs. Click Start > Power > Restart to clear system memory, release locked background threads, and restart core Windows services.", "tip": "Avoid using \"Shut Down\" because Windows Fast Startup can retain cached application errors."}
    ]'::jsonb,
    'published',
    '2-3 mins',
    NOW()
),
(
    '00000000-0000-0000-0000-000000000004'::uuid,
    'No Internet or Wi-Fi Connection',
    'Network/Internet',
    'No Internet Connection',
    'Diagnose Wi-Fi adapter drops, corporate network access, and IP configuration resets.',
    'Quick diagnostics for wireless adapter stalls, DHCP lease renewals, and corporate SSID authentication.',
    '[
        {"title": "Cycle Airplane Mode to Reset Network Chip", "instruction": "Click the Network icon in the Windows taskbar, toggle Airplane Mode ON, wait 10 seconds, and turn Airplane Mode OFF to re-initialize the wireless adapter.", "tip": "This forces your Wi-Fi radio to re-negotiate connection with the nearest access point."},
        {"title": "Confirm Corporate Network Selection", "instruction": "Verify you are connecting to the official Linaheim network rather than an unauthenticated guest Wi-Fi. Ensure your device is within standard signal range.", "tip": "If prompted for credentials, re-enter your corporate username and password."},
        {"title": "Run Built-In Windows Network Troubleshooter", "instruction": "Right-click the Network icon in your taskbar, select \"Diagnose network problems\", and allow Windows to automatically renew your IP lease and flush the DNS cache.", "tip": "The troubleshooter can resolve DHCP lease conflicts automatically."},
        {"title": "Inspect Ethernet Cable (If Wired)", "instruction": "If using a physical wired connection, verify the RJ-45 cable tab clicks securely into the port and that green/amber activity lights are blinking.", "tip": "Try plugging into an adjacent network port if available."}
    ]'::jsonb,
    'published',
    '3-5 mins',
    NOW()
),
(
    '00000000-0000-0000-0000-000000000005'::uuid,
    'Outlook Cannot Send or Receive Emails',
    'Email/Outlook',
    'Cannot Send Email',
    'Fix Outbox delivery stalls, offline Exchange modes, and mailbox synchronization errors.',
    'Troubleshooting steps for stuck outgoing emails, Exchange connectivity flags, and add-in isolation.',
    '[
        {"title": "Check Exchange Connection Status", "instruction": "Look at the bottom right status bar in Outlook. Ensure it displays \"Connected to: Microsoft Exchange\". If it says \"Disconnected\" or \"Working Offline\", click the \"Send / Receive\" ribbon tab and toggle off \"Work Offline\".", "tip": "Toggling Work Offline twice forces a connection refresh to the Exchange server."},
        {"title": "Check Outbox for Oversized Attachments", "instruction": "Click on your Outbox folder. If an email with a file larger than 25 MB is stuck in transit, drag it into Drafts or delete it so subsequent emails can send.", "tip": "Use OneDrive or corporate cloud share links for files exceeding 20 MB."},
        {"title": "Test Webmail in Browser", "instruction": "Open your web browser and navigate to the corporate webmail portal. Log in to check if emails send and receive normally through the browser.", "tip": "If webmail works, the issue is strictly local to your desktop Outlook installation."},
        {"title": "Start Outlook in Safe Mode", "instruction": "Press Windows Key + R, type `outlook.exe /safe`, and click OK. If Outlook operates normally in safe mode, an installed add-in is causing the sending conflict.", "tip": "Safe mode temporarily disables third-party antivirus and productivity plugins."}
    ]'::jsonb,
    'published',
    '3-4 mins',
    NOW()
),
(
    '00000000-0000-0000-0000-000000000006'::uuid,
    'Password or Account Locked Out',
    'Account/Access',
    'Account Locked',
    'Guidelines for Active Directory lockout timeouts, credential caching, and authentication.',
    'Protocols for locked credentials, lockout countdown intervals, and mobile device credential desynchronization.',
    '[
        {"title": "Verify Caps Lock & Keyboard Layout", "instruction": "Ensure Caps Lock is turned off and your keyboard input language is set correctly before entering your passphrase.", "tip": "Click the \"eye\" icon in the password field to verify characters as you type."},
        {"title": "Wait for the Automatic Lockout Expiration", "instruction": "For standard corporate security policy, temporary account lockouts automatically reset after 15 minutes of zero login attempts. Please wait 15 minutes without typing your password.", "tip": "Repeatedly entering passwords during a lockout resets the 15-minute countdown."},
        {"title": "Disconnect Stored Credentials on Mobile Devices", "instruction": "If you recently changed your password, ensure secondary devices (work phone, tablet) are not repeatedly sending expired cached credentials over Wi-Fi.", "tip": "Turn off Wi-Fi on secondary devices until your primary computer password is confirmed."},
        {"title": "Use Self-Service Password Reset (SSPR)", "instruction": "If configured for your account, navigate to the corporate Self-Service Password Reset portal on your smartphone and complete multi-factor verification.", "tip": "You will need access to your registered authenticator app or SMS device."}
    ]'::jsonb,
    'published',
    '2-4 mins',
    NOW()
),
(
    '00000000-0000-0000-0000-000000000007'::uuid,
    'Printer Offline or Not Responding',
    'Printer',
    'Printer Offline',
    'Resolve print spooler queue jams, offline driver statuses, and network printer detection.',
    'Actionable steps to unblock local print queues, restart Windows spooler service, and verify subnet reachability.',
    '[
        {"title": "Check Physical Printer Status & Paper Trays", "instruction": "Ensure the printer is powered on and the LCD screen shows \"Ready\". Check for error alerts such as \"Paper Jam\", \"Door Open\", or \"Empty Paper Tray\".", "tip": "Clear any small paper fragments from the rear roller access door."},
        {"title": "Clear Stuck Print Spooler Queue", "instruction": "Open Windows Settings > Bluetooth & Devices > Printers & Scanners. Select the printer, open the print queue, click the three dots on stuck jobs, and select \"Cancel\".", "tip": "A single corrupt print job blocks all subsequent documents in the queue."},
        {"title": "Restart the Windows Print Spooler Service", "instruction": "Press Windows Key + R, type `services.msc`, and press Enter. Scroll down to \"Print Spooler\", right-click it, and select \"Restart\".", "tip": "This clears memory buffers and re-initiates communication with network print queues."},
        {"title": "Verify Network or Office VPN Connection", "instruction": "Shared network departmental printers require your workstation to be physically connected to the office network or connected via corporate VPN if working remotely.", "tip": "Printers will show \"Offline\" if your laptop cannot ping the office subnet."}
    ]'::jsonb,
    'published',
    '3-5 mins',
    NOW()
),
(
    '00000000-0000-0000-0000-000000000008'::uuid,
    'Slow System Performance & High Memory',
    'System/Application',
    'System Performance',
    'Identify CPU spikes, resource-heavy background processes, and disk utilization.',
    'Standard diagnostic workflow for workstation lag, excessive memory footprint, and storage paging saturation.',
    '[
        {"title": "Inspect Resource Usage in Task Manager", "instruction": "Press Ctrl + Shift + Esc to open Task Manager. Check the CPU, Memory, and Disk columns. Identify any background process consuming more than 70% of resources.", "tip": "Click on a column header to sort processes from highest to lowest usage."},
        {"title": "Close Unused Browser Tabs & Applications", "instruction": "Modern web applications consume considerable system memory. Close tabs running streaming media, heavy spreadsheets, or background dashboards.", "tip": "Bookmark tabs you need later to free up system memory immediately."},
        {"title": "Verify Free Hard Drive Space", "instruction": "Open File Explorer > This PC. Confirm your primary C: drive has at least 15 GB of free space available for Windows virtual paging memory.", "tip": "If storage is critically low (red bar), empty the Windows Recycle Bin."},
        {"title": "Perform a Complete Clean Restart", "instruction": "Click Start > Power > Restart. This flushes system caches, resets operating system pagefiles, and stops rogue background updater loops.", "tip": "Workstations should be restarted at least once weekly for optimal performance."}
    ]'::jsonb,
    'published',
    '3-5 mins',
    NOW()
)
ON CONFLICT (id) DO UPDATE SET
    title = EXCLUDED.title,
    category = EXCLUDED.category,
    summary = EXCLUDED.summary,
    content = EXCLUDED.content,
    steps = EXCLUDED.steps,
    status = EXCLUDED.status,
    estimated_time = EXCLUDED.estimated_time;

COMMIT;

