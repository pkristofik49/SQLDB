// Each entry lists the real Vue components exercised by this scenario.
const groups = [
  [
    'Prvky rozhraní',
    'Interface',
    [
      [
        'controls',
        'Settings2',
        'Ovládací prvky',
        'Controls',
        'EditorSwitch FontStyleSelect ConnectionToggle SchemaRefresh',
      ],
      [
        'icons',
        'Layers',
        'Ikony',
        'Icons',
        'AppIcon DatabaseIcon OracleMark PostgresMark SqliteMark',
      ],
      [
        'dialogs',
        'CircleAlert',
        'Dialogy a hlášení',
        'Dialogs and messages',
        'ActionDialog KillSessionDialog DirectoryPicker',
      ],
    ],
  ],
  [
    'Pracovní plocha',
    'Workspace',
    [
      [
        'editor',
        'FileCode2',
        'SQL editor',
        'SQL editor',
        'WorkspaceTabs WorkspaceSplitter SqlEditor SqlCode EditorToggle',
      ],
      [
        'results',
        'Table2',
        'Výsledky a LOB',
        'Results and LOBs',
        'DataGrid LobDialog',
      ],
      ['output', 'Terminal', 'Výstup Oracle', 'Oracle output', 'DbmsOutput'],
      [
        'explorer',
        'Database',
        'DB Explorer',
        'DB Explorer',
        'ExplorerSchemas SchemaObjects SchemaRefresh ' +
          'OtherSchemas ExplorerActions',
      ],
      [
        'structure',
        'Columns3',
        'Struktura objektu',
        'Object structure',
        'ObjectStructure TableObjects',
      ],
      [
        'ddl',
        'Braces',
        'Definice a DDL',
        'Definition and DDL',
        'DefinitionSettings OracleTransforms SqlCode',
      ],
      [
        'projects',
        'FolderPlus',
        'Projekty a Git',
        'Projects and Git',
        'ProjectsPane ProjectModal ProjectRepository',
      ],
      ['files', 'Files', 'Soubory projektu', 'Project files', 'ProjectFiles'],
    ],
  ],
  [
    'Připojení',
    'Connections',
    [
      [
        'tree',
        'ListTree',
        'Strom připojení',
        'Connection tree',
        'ConnectionTree ConnectionToolbar AccountActions ' +
          'AccountButton FlatAccountLabel SidebarPanes ' +
          'PaneToggle SlideBranch',
      ],
      [
        'database',
        'Database',
        'Databáze a TNS',
        'Database and TNS',
        'ConnectionModal OracleDirectoryField OracleTnsSettings ' +
          'ConnectionTest OracleConnectionFields',
      ],
      [
        'postgres',
        'Database',
        'PostgreSQL',
        'PostgreSQL',
        'PostgresConnectionFields NetworkFields',
      ],
      ['sqlite', 'Database', 'SQLite', 'SQLite', 'SqliteConnectionFields'],
      [
        'user',
        'Plug',
        'Uživatel',
        'User',
        'ConnectionModal UserPasswordField ConnectionTest',
      ],
      ['proxy', 'KeyRound', 'Proxy schéma', 'Proxy schema', 'ProxyModal'],
      [
        'folder',
        'FolderOpen',
        'Složka databází',
        'Database folder',
        'DatabaseGroupModal',
      ],
      [
        'expiry',
        'Clock3',
        'Platnost hesla',
        'Password expiry',
        'OraclePassword',
      ],
    ],
  ],
  [
    'Nástroje',
    'Tools',
    [
      [
        'sessions',
        'Activity',
        'Prohlížeč relací',
        'Session browser',
        'SessionBrowser SessionColumns SessionGrid SqlStats KillSessionDialog',
      ],
      [
        'plan',
        'ListTree',
        'Prováděcí plán',
        'Execution plan',
        'SessionPlan SqlStats',
      ],
      [
        'activity',
        'History',
        'Aktivita SQL',
        'SQL activity',
        'QueryActivity ActivityRuns',
      ],
      [
        'network',
        'Network',
        'Síťová volání',
        'Network calls',
        'NetworkHistory',
      ],
      ['history', 'Clock3', 'Historie SQL', 'SQL history', 'App'],
      [
        'compare',
        'ArrowRightLeft',
        'Porovnání',
        'Comparison',
        'SchemaCompare CompareDiff MigrationScripts',
      ],
      [
        'tests',
        'FlaskConical',
        'Testy utPLSQL',
        'utPLSQL tests',
        'UnitTests UnitReport',
      ],
    ],
  ],
  [
    'Nastavení',
    'Settings',
    [
      [
        'settings',
        'Settings',
        'Nastavení aplikace',
        'App settings',
        'AppSettings DatabaseLabelSettings ' +
          'DatabaseListSettings ConnectionToolbarSettings ' +
          'ActivityBarSettings ObjectTypeSettings ParameterSettings',
      ],
      [
        'colors',
        'Palette',
        'Motivy a palety',
        'Themes and palettes',
        'ThemeSettings ThemeSample FontStyleSelect',
      ],
      ['grid', 'Table2', 'Vzhled tabulek', 'Grid appearance', 'GridSettings'],
      ['help', 'BookOpen', 'Nápověda', 'Help', 'App'],
    ],
  ],
];
export const scenes = groups.flatMap(([cs, en, items]) =>
  items.map(([id, icon, name, title, parts]) => ({
    id,
    icon,
    group: [cs, en],
    title: [name, title],
    parts: parts.split(' '),
  })),
);
