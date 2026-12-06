export interface ServiceCategory { slug: string; name: string; summary: string; tasks: string[]; engineers: string }

/** Public marketing copy. The authoritative, editable catalogue lives in the database (admin-managed in Phase 4). */
export const serviceCategories: ServiceCategory[] = [
  { slug: 'security-surveillance', name: 'Security and surveillance', summary: 'Cameras, biometrics and access control that keep premises safe and accounted for.',
    engineers: 'CCTV, biometric and access control specialists',
    tasks: ['CCTV camera installation and configuration', 'Repair and maintenance of existing CCTV systems', 'Biometric attendance and time-keeping setup', 'Door access control and keycard systems', 'Alarm system installation'] },
  { slug: 'networking-infrastructure', name: 'Networking and infrastructure', summary: 'Reliable cabling, fibre and Wi-Fi so your offices, shops and homes stay connected.',
    engineers: 'Network and cabling engineers',
    tasks: ['Structured cabling for offices and buildings', 'Fibre optic installation and splicing', 'Router and switch configuration', 'Wi-Fi coverage design and installation', 'Network fault finding'] },
  { slug: 'computer-hardware', name: 'Computer and hardware support', summary: 'Hands-on repair and upgrades for laptops, desktops and printers.',
    engineers: 'Hardware repair technicians',
    tasks: ['Laptop and desktop diagnostics and repair', 'Memory, storage and component upgrades', 'Operating system reinstalls and data recovery', 'Printer servicing and troubleshooting'] },
  { slug: 'server-it-support', name: 'Server and IT support', summary: 'Servers, backups and security managed by people who understand your environment.',
    engineers: 'Systems administrators and security engineers',
    tasks: ['Server installation and administration', 'Backup and disaster-recovery setup', 'Cybersecurity assessments and hardening', 'On-site IT support for small and medium businesses'] },
  { slug: 'safety-building-technology', name: 'Safety and building technology', summary: 'Fire detection and building systems installed and tested properly.',
    engineers: 'Fire alarm and building systems technicians',
    tasks: ['Fire alarm panel and detector installation', 'Smoke detector servicing', 'Intercom and gate systems'] },
  { slug: 'telecom-audiovisual', name: 'Telecommunications and audiovisual systems', summary: 'Phones, screens and meeting rooms that work the first time.',
    engineers: 'Telephony and audiovisual technicians',
    tasks: ['PABX and office telephone systems', 'TV installation and wall mounting', 'Conference room audiovisual setup'] },
  { slug: 'general-technical', name: 'General technical support', summary: 'Not sure what is wrong? Describe it and we will route it to the right engineer.',
    engineers: 'Multi-skilled technicians',
    tasks: ['General troubleshooting', 'Software support', 'Other technical services'] },
];
