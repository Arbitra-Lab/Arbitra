export interface TranslationKeys {
  common: {
    loading: string;
    save: string;
    cancel: string;
    confirm: string;
    delete: string;
    edit: string;
    close: string;
    back: string;
    next: string;
    submit: string;
    search: string;
    filter: string;
    export: string;
    connect: string;
    disconnect: string;
    settings: string;
    profile: string;
    logout: string;
    noResults: string;
    error: string;
    retry: string;
  };
  nav: {
    dashboard: string;
    properties: string;
    messages: string;
    payments: string;
    documents: string;
    notifications: string;
    stellarAccounts: string;
    transactions: string;
    profile: string;
    security: string;
    overview: string;
    wallet: string;
    agreements: string;
    disputes: string;
    analytics: string;
    userDashboard: string;
  };
  auth: {
    login: string;
    signup: string;
    email: string;
    password: string;
    forgotPassword: string;
    loginSuccess: string;
    logoutSuccess: string;
    invalidCredentials: string;
    sessionExpired: string;
  };
  stellar: {
    accounts: string;
    account: string;
    publicKey: string;
    balance: string;
    status: string;
    active: string;
    inactive: string;
    accountType: string;
    createdAt: string;
    lastActivity: string;
    history: string;
    settings: string;
    connectAccount: string;
    disconnectAccount: string;
    noAccounts: string;
    syncAccount: string;
    exportData: string;
    signers: string;
    trustlines: string;
    dataEntries: string;
    sequenceNumber: string;
  };
  messaging: {
    messages: string;
    newMessage: string;
    send: string;
    typeMessage: string;
    noConversations: string;
    searchConversations: string;
    connected: string;
    reconnecting: string;
    typing: string;
    today: string;
    yesterday: string;
    startConversation: string;
    fileAttachment: string;
    readReceipt: string;
    sent: string;
  };
  errors: {
    network: string;
    server: string;
    unauthorized: string;
    notFound: string;
    validation: string;
    unknown: string;
  };
  payments: {
    payments: string;
    amount: string;
    status: string;
    date: string;
    pending: string;
    completed: string;
    failed: string;
    initiated: string;
  };
  settings: {
    title: string;
    subtitle: string;
    tabs: {
      profile: string;
      payments: string;
      notifications: string;
      security: string;
      referrals: string;
      shortcuts: string;
    };
    languageRegion: string;
    languageRegionDescription: string;
    language: string;
    currency: string;
  };
  shortcuts: {
    title: string;
    description: string;
    helpTitle: string;
    helpHint: string;
    change: string;
    reset: string;
    resetAll: string;
    pressKeys: string;
    conflict: string;
    categories: {
      general: string;
      navigation: string;
    };
    actions: {
      newAgreement: string;
      save: string;
      search: string;
      showHelp: string;
      goDashboard: string;
      goAgreements: string;
      goTransactions: string;
      goDisputes: string;
      goSettings: string;
    };
  };
  timeline: {
    title: string;
    description: string;
    listView: string;
    timelineView: string;
    allTypes: string;
    dateFrom: string;
    dateTo: string;
    participant: string;
    allParticipants: string;
    clearFilters: string;
    noEvents: string;
    participants: string;
    types: {
      agreement: string;
      payment: string;
      dispute: string;
      escalation: string;
      decision: string;
    };
  };
  contacts: {
    searchPlaceholder: string;
    favorites: string;
    suggested: string;
    results: string;
    noMatches: string;
    addFavorite: string;
    removeFavorite: string;
    showHistory: string;
    hideHistory: string;
    agreementCount: string;
    lastAgreement: string;
  };
}

export const en: TranslationKeys = {
  common: {
    loading: 'Loading...',
    save: 'Save',
    cancel: 'Cancel',
    confirm: 'Confirm',
    delete: 'Delete',
    edit: 'Edit',
    close: 'Close',
    back: 'Back',
    next: 'Next',
    submit: 'Submit',
    search: 'Search',
    filter: 'Filter',
    export: 'Export',
    connect: 'Connect',
    disconnect: 'Disconnect',
    settings: 'Settings',
    profile: 'Profile',
    logout: 'Log out',
    noResults: 'No results found',
    error: 'Something went wrong',
    retry: 'Retry',
    overview: 'Overview',
    wallet: 'Wallet',
    agreements: 'Agreements',
    disputes: 'Disputes',
    analytics: 'Analytics',
    userDashboard: 'User Dashboard',
  },
  nav: {
    dashboard: 'Dashboard',
    properties: 'Properties',
    messages: 'Messages',
    payments: 'Payments',
    documents: 'Documents',
    notifications: 'Notifications',
    stellarAccounts: 'Stellar Accounts',
    transactions: 'Transactions',
    profile: 'Profile',
    security: 'Security',
  },
  auth: {
    login: 'Log in',
    signup: 'Sign up',
    email: 'Email',
    password: 'Password',
    forgotPassword: 'Forgot password?',
    loginSuccess: 'Login successful',
    logoutSuccess: 'Logged out successfully',
    invalidCredentials: 'Invalid email or password',
    sessionExpired: 'Your session has expired. Please log in again.',
  },
  stellar: {
    accounts: 'Stellar Accounts',
    account: 'Stellar Account',
    publicKey: 'Public Key',
    balance: 'Balance',
    status: 'Status',
    active: 'Active',
    inactive: 'Inactive',
    accountType: 'Account Type',
    createdAt: 'Created',
    lastActivity: 'Last Activity',
    history: 'Transaction History',
    settings: 'Account Settings',
    connectAccount: 'Connect Account',
    disconnectAccount: 'Disconnect Account',
    noAccounts: 'No Stellar accounts found',
    syncAccount: 'Sync Account',
    exportData: 'Export Data',
    signers: 'Signers',
    trustlines: 'Trustlines',
    dataEntries: 'Data Entries',
    sequenceNumber: 'Sequence Number',
  },
  messaging: {
    messages: 'Messages',
    newMessage: 'New Message',
    send: 'Send',
    typeMessage: 'Type a message...',
    noConversations: 'No conversations yet',
    searchConversations: 'Search conversations...',
    connected: 'Connected',
    reconnecting: 'Reconnecting...',
    typing: 'typing...',
    today: 'Today',
    yesterday: 'Yesterday',
    startConversation: 'Start the conversation',
    fileAttachment: 'Attach file',
    readReceipt: 'Read',
    sent: 'Sent',
  },
  errors: {
    network: 'Network error. Please check your connection.',
    server: 'Server error. Please try again later.',
    unauthorized: 'You are not authorized to perform this action.',
    notFound: 'The requested resource was not found.',
    validation: 'Please check your input and try again.',
    unknown: 'An unexpected error occurred.',
  },
  payments: {
    payments: 'Payments',
    amount: 'Amount',
    status: 'Status',
    date: 'Date',
    pending: 'Pending',
    completed: 'Completed',
    failed: 'Failed',
    initiated: 'Payment initiated',
  },
  settings: {
    title: 'Settings & Preferences',
    subtitle:
      'Manage your profile, payment methods, notifications, security, referrals and keyboard shortcuts.',
    tabs: {
      profile: 'Profile',
      payments: 'Payments',
      notifications: 'Notifications',
      security: 'Security',
      referrals: 'Referrals',
      shortcuts: 'Shortcuts',
    },
    languageRegion: 'Language & Region',
    languageRegionDescription:
      'Set your default language and currency. The interface updates immediately.',
    language: 'Language',
    currency: 'Preferred currency',
  },
  shortcuts: {
    title: 'Keyboard Shortcuts',
    description:
      'Speed up common actions. Click "Change" and press a new key combination to customise a shortcut.',
    helpTitle: 'Keyboard shortcuts',
    helpHint: 'Press ? at any time to show this list. Press Esc to close.',
    change: 'Change',
    reset: 'Reset',
    resetAll: 'Reset all to defaults',
    pressKeys: 'Press keys…',
    conflict: 'Already used by "{action}"',
    categories: {
      general: 'General',
      navigation: 'Navigation',
    },
    actions: {
      newAgreement: 'New agreement',
      save: 'Save current form',
      search: 'Focus search',
      showHelp: 'Show keyboard shortcuts',
      goDashboard: 'Go to dashboard',
      goAgreements: 'Go to agreements',
      goTransactions: 'Go to transactions',
      goDisputes: 'Go to disputes',
      goSettings: 'Go to settings',
    },
  },
  timeline: {
    title: 'Activity Timeline',
    description:
      'Agreements, payments, disputes and decisions in chronological order.',
    listView: 'List',
    timelineView: 'Timeline',
    allTypes: 'All event types',
    dateFrom: 'From',
    dateTo: 'To',
    participant: 'Participant',
    allParticipants: 'All participants',
    clearFilters: 'Clear filters',
    noEvents: 'No events match the selected filters.',
    participants: 'Participants',
    types: {
      agreement: 'Agreement',
      payment: 'Payment',
      dispute: 'Dispute',
      escalation: 'Escalation',
      decision: 'Decision',
    },
  },
  contacts: {
    searchPlaceholder: 'Search contacts by name, email or address',
    favorites: 'Favorites',
    suggested: 'Recent & frequent',
    results: 'Matching contacts',
    noMatches: 'No matching contacts',
    addFavorite: 'Add to favorites',
    removeFavorite: 'Remove from favorites',
    showHistory: 'Show agreement history',
    hideHistory: 'Hide agreement history',
    agreementCount: '{count} past agreements',
    lastAgreement: 'Last agreement: {date}',
  },
};
