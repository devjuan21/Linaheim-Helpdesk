/**
 * Linaheim IT Helpdesk - Guided Troubleshooting Topics
 * Safe, step-by-step diagnostic instructional flows for common end-user IT issues.
 */

export const TROUBLESHOOTING_TOPICS = [
  {
    id: 'hw-power',
    title: "Computer Won't Turn On",
    category: 'Hardware',
    subcategory: "Computer Won't Turn On",
    estimatedTime: '3-5 mins',
    summary: 'Diagnose power supply, charging cables, adapter indicators, and hardware power reset procedures.',
    steps: [
      {
        title: 'Check Power Cables & Wall Outlet',
        instruction: 'Ensure the power cable is firmly plugged into both your computer/dock and the electrical socket. If using a power strip or surge protector, verify its power switch is turned on and try plugging directly into the wall outlet.',
        tip: 'Look for the small charging indicator LED near the charging port or on the AC adapter brick.',
      },
      {
        title: 'Inspect Power Adapter Indicator Light',
        instruction: 'Verify whether the LED light on your power brick or laptop chassis is glowing. If the light is blinking, off, or dim, the charger may be faulty or disconnected.',
        tip: 'If in the office, test using a known-working identical charger from a colleague.',
      },
      {
        title: 'Disconnect All External Peripherals',
        instruction: 'Unplug all external USB devices, docking stations, monitors, dongles, and flash drives. Occasionally, a faulty USB accessory can trigger a motherboard power safety shutdown.',
        tip: 'Attempt to power on the computer with ONLY the power cable connected.',
      },
      {
        title: 'Perform a Hard Power Cycle Reset',
        instruction: 'For laptops: Disconnect the charger, press and hold the power button continuously for 25 to 30 seconds, then release. Plug the charger back in and press the power button once normally to boot.',
        tip: 'This drains residual motherboard capacitance and clears temporary BIOS lockups.',
      },
    ],
  },
  {
    id: 'hw-monitor',
    title: 'Monitor Display or Screen Flickering',
    category: 'Hardware',
    subcategory: 'Monitor Issue',
    estimatedTime: '3-4 mins',
    summary: 'Troubleshoot blank screens, display flickering, cable connections, and secondary monitor detection.',
    steps: [
      {
        title: 'Verify Physical Video Cable Connections',
        instruction: 'Firmly re-seat the HDMI, DisplayPort, or USB-C cable connecting your computer to the monitor. Ensure thumb screws or locking clips are properly engaged.',
        tip: 'Disconnect both ends of the video cable and plug them back in securely.',
      },
      {
        title: 'Check Monitor Power & Input Source',
        instruction: 'Ensure the monitor power button is turned on (power LED should be blue or white, not orange/sleeping). Use the physical buttons on the monitor bezel to cycle input channels to match your cable (e.g., HDMI 1, DP 1).',
        tip: 'If the power light is amber/orange, the monitor is not receiving a video signal from your computer.',
      },
      {
        title: 'Wake Graphics Driver Shortcut',
        instruction: 'On your keyboard, simultaneously press Windows Key + Ctrl + Shift + B. The screen will momentarily flicker and emit a short beep as the display driver resets.',
        tip: 'This restarts the Windows graphics pipeline without closing your running programs.',
      },
      {
        title: 'Test Direct Connection Without Docking Station',
        instruction: 'If you are using a multiport hub or docking station, bypass it and plug the monitor cable directly into your laptop native video port.',
        tip: 'Docking stations frequently require firmware or power resets.',
      },
    ],
  },
  {
    id: 'sw-freeze',
    title: 'Application Not Responding or Freezing',
    category: 'Software',
    subcategory: 'Application Not Responding',
    estimatedTime: '2-3 mins',
    summary: 'Safely terminate hung programs, clear software cache, and restore application responsiveness.',
    steps: [
      {
        title: 'Force Terminate Hung Process via Task Manager',
        instruction: 'Press Ctrl + Shift + Esc to open Task Manager. Locate the frozen application in the Processes list, select it, and click "End Task" in the top bar.',
        tip: 'Give the system 10 seconds to release file locks before reopening the application.',
      },
      {
        title: 'Clear Application Cache & Temp Files',
        instruction: 'If using a web-based corporate application, clear browser cookies and cached images (Ctrl + Shift + Delete), then relaunch the browser in a private/incognito window.',
        tip: 'Corrupt local browser cache is the leading cause of web portal loading stalls.',
      },
      {
        title: 'Perform a Clean Computer Restart',
        instruction: 'Save work in any other open programs. Click Start > Power > Restart to clear system memory, release locked background threads, and restart core Windows services.',
        tip: 'Avoid using "Shut Down" because Windows Fast Startup can retain cached application errors.',
      },
    ],
  },
  {
    id: 'net-wifi',
    title: 'No Internet or Wi-Fi Connection',
    category: 'Network/Internet',
    subcategory: 'No Internet Connection',
    estimatedTime: '3-5 mins',
    summary: 'Diagnose Wi-Fi adapter drops, corporate network access, and IP configuration resets.',
    steps: [
      {
        title: 'Cycle Airplane Mode to Reset Network Chip',
        instruction: 'Click the Network icon in the Windows taskbar, toggle Airplane Mode ON, wait 10 seconds, and turn Airplane Mode OFF to re-initialize the wireless adapter.',
        tip: 'This forces your Wi-Fi radio to re-negotiate connection with the nearest access point.',
      },
      {
        title: 'Confirm Corporate Network Selection',
        instruction: 'Verify you are connecting to the official Linaheim network rather than an unauthenticated guest Wi-Fi. Ensure your device is within standard signal range.',
        tip: 'If prompted for credentials, re-enter your corporate username and password.',
      },
      {
        title: 'Run Built-In Windows Network Troubleshooter',
        instruction: 'Right-click the Network icon in your taskbar, select "Diagnose network problems", and allow Windows to automatically renew your IP lease and flush the DNS cache.',
        tip: 'The troubleshooter can resolve DHCP lease conflicts automatically.',
      },
      {
        title: 'Inspect Ethernet Cable (If Wired)',
        instruction: 'If using a physical wired connection, verify the RJ-45 cable tab clicks securely into the port and that green/amber activity lights are blinking.',
        tip: 'Try plugging into an adjacent network port if available.',
      },
    ],
  },
  {
    id: 'email-sync',
    title: 'Outlook Cannot Send or Receive Emails',
    category: 'Email/Outlook',
    subcategory: 'Cannot Send Email',
    estimatedTime: '3-4 mins',
    summary: 'Fix Outbox delivery stalls, offline Exchange modes, and mailbox synchronization errors.',
    steps: [
      {
        title: 'Check Exchange Connection Status',
        instruction: 'Look at the bottom right status bar in Outlook. Ensure it displays "Connected to: Microsoft Exchange". If it says "Disconnected" or "Working Offline", click the "Send / Receive" ribbon tab and toggle off "Work Offline".',
        tip: 'Toggling Work Offline twice forces a connection refresh to the Exchange server.',
      },
      {
        title: 'Check Outbox for Oversized Attachments',
        instruction: 'Click on your Outbox folder. If an email with a file larger than 25 MB is stuck in transit, drag it into Drafts or delete it so subsequent emails can send.',
        tip: 'Use OneDrive or corporate cloud share links for files exceeding 20 MB.',
      },
      {
        title: 'Test Webmail in Browser',
        instruction: 'Open your web browser and navigate to the corporate webmail portal. Log in to check if emails send and receive normally through the browser.',
        tip: 'If webmail works, the issue is strictly local to your desktop Outlook installation.',
      },
      {
        title: 'Start Outlook in Safe Mode',
        instruction: 'Press Windows Key + R, type `outlook.exe /safe`, and click OK. If Outlook operates normally in safe mode, an installed add-in is causing the sending conflict.',
        tip: 'Safe mode temporarily disables third-party antivirus and productivity plugins.',
      },
    ],
  },
  {
    id: 'acc-lockout',
    title: 'Password or Account Locked Out',
    category: 'Account/Access',
    subcategory: 'Account Locked',
    estimatedTime: '2-4 mins',
    summary: 'Guidelines for Active Directory lockout timeouts, credential caching, and authentication.',
    steps: [
      {
        title: 'Verify Caps Lock & Keyboard Layout',
        instruction: 'Ensure Caps Lock is turned off and your keyboard input language is set correctly before entering your passphrase.',
        tip: 'Click the "eye" icon in the password field to verify characters as you type.',
      },
      {
        title: 'Wait for the Automatic Lockout Expiration',
        instruction: 'For standard corporate security policy, temporary account lockouts automatically reset after 15 minutes of zero login attempts. Please wait 15 minutes without typing your password.',
        tip: 'Repeatedly entering passwords during a lockout resets the 15-minute countdown.',
      },
      {
        title: 'Disconnect Stored Credentials on Mobile Devices',
        instruction: 'If you recently changed your password, ensure secondary devices (work phone, tablet) are not repeatedly sending expired cached credentials over Wi-Fi.',
        tip: 'Turn off Wi-Fi on secondary devices until your primary computer password is confirmed.',
      },
      {
        title: 'Use Self-Service Password Reset (SSPR)',
        instruction: 'If configured for your account, navigate to the corporate Self-Service Password Reset portal on your smartphone and complete multi-factor verification.',
        tip: 'You will need access to your registered authenticator app or SMS device.',
      },
    ],
  },
  {
    id: 'prt-offline',
    title: 'Printer Offline or Not Responding',
    category: 'Printer',
    subcategory: 'Printer Offline',
    estimatedTime: '3-5 mins',
    summary: 'Resolve print spooler queue jams, offline driver statuses, and network printer detection.',
    steps: [
      {
        title: 'Check Physical Printer Status & Paper Trays',
        instruction: 'Ensure the printer is powered on and the LCD screen shows "Ready". Check for error alerts such as "Paper Jam", "Door Open", or "Empty Paper Tray".',
        tip: 'Clear any small paper fragments from the rear roller access door.',
      },
      {
        title: 'Clear Stuck Print Spooler Queue',
        instruction: 'Open Windows Settings > Bluetooth & Devices > Printers & Scanners. Select the printer, open the print queue, click the three dots on stuck jobs, and select "Cancel".',
        tip: 'A single corrupt print job blocks all subsequent documents in the queue.',
      },
      {
        title: 'Restart the Windows Print Spooler Service',
        instruction: 'Press Windows Key + R, type `services.msc`, and press Enter. Scroll down to "Print Spooler", right-click it, and select "Restart".',
        tip: 'This clears memory buffers and re-initiates communication with network print queues.',
      },
      {
        title: 'Verify Network or Office VPN Connection',
        instruction: 'Shared network departmental printers require your workstation to be physically connected to the office network or connected via corporate VPN if working remotely.',
        tip: 'Printers will show "Offline" if your laptop cannot ping the office subnet.',
      },
    ],
  },
  {
    id: 'sys-speed',
    title: 'Slow System Performance & High Memory',
    category: 'System/Application',
    subcategory: 'System Performance',
    estimatedTime: '3-5 mins',
    summary: 'Identify CPU spikes, resource-heavy background processes, and disk utilization.',
    steps: [
      {
        title: 'Inspect Resource Usage in Task Manager',
        instruction: 'Press Ctrl + Shift + Esc to open Task Manager. Check the CPU, Memory, and Disk columns. Identify any background process consuming more than 70% of resources.',
        tip: 'Click on a column header to sort processes from highest to lowest usage.',
      },
      {
        title: 'Close Unused Browser Tabs & Applications',
        instruction: 'Modern web applications consume considerable system memory. Close tabs running streaming media, heavy spreadsheets, or background dashboards.',
        tip: 'Bookmark tabs you need later to free up system memory immediately.',
      },
      {
        title: 'Verify Free Hard Drive Space',
        instruction: 'Open File Explorer > This PC. Confirm your primary C: drive has at least 15 GB of free space available for Windows virtual paging memory.',
        tip: 'If storage is critically low (red bar), empty the Windows Recycle Bin.',
      },
      {
        title: 'Perform a Complete Clean Restart',
        instruction: 'Click Start > Power > Restart. This flushes system caches, resets operating system pagefiles, and stops rogue background updater loops.',
        tip: 'Workstations should be restarted at least once weekly for optimal performance.',
      },
    ],
  },
  {
    id: 'gen-peripheral',
    title: 'General Peripheral & Audio Device Issues',
    category: 'Other',
    subcategory: 'General IT Issue',
    estimatedTime: '2-4 mins',
    summary: 'Basic diagnostics for wireless mice, headsets, keyboards, and audio input/output settings.',
    steps: [
      {
        title: 'Verify Cable or Bluetooth Pairing',
        instruction: 'For wireless peripherals, verify battery levels or charging state. Disconnect the USB wireless receiver, plug it into an alternate USB port, and cycle the device power switch.',
        tip: 'Try testing the peripheral directly with an included USB charging cable.',
      },
      {
        title: 'Check Windows Sound Output & Input Devices',
        instruction: 'Click the Speaker icon in the taskbar, click "Select a sound output", and ensure your preferred headset or speaker is highlighted instead of the monitor speaker.',
        tip: 'Applications like Teams or Zoom also have their own device selection settings.',
      },
      {
        title: 'Restart Core Audio Services',
        instruction: 'If audio is completely silent or crackling, restart your computer to re-initialize the audio driver stack.',
        tip: 'A quick restart fixes over 90% of audio and microphone glitches.',
      },
    ],
  },
];
