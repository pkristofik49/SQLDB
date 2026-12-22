export const objectKinds = {
  TABLE:{label:'Tabulky',icon:'Table2'},
  VIEW:{label:'Pohledy',icon:'Eye'},
  'MATERIALIZED VIEW':{label:'Materializované pohledy',icon:'Eye'},
  TRIGGER:{label:'Triggery',icon:'Zap'},
  INDEX:{label:'Indexy',icon:'KeyRound'},
  SEQUENCE:{label:'Sekvence',icon:'ListTree'},
  SYNONYM:{label:'Synonyma',icon:'ArrowUpRight'},
  PACKAGE:{label:'Balíčky',icon:'Layers'},
  'PACKAGE BODY':{label:'Těla balíčků',icon:'Layers'},
  PROCEDURE:{label:'Procedury',icon:'Code2'},
  FUNCTION:{label:'Funkce',icon:'Braces'},
  TYPE:{label:'Typy',icon:'Braces'},
  'TYPE BODY':{label:'Těla typů',icon:'Braces'},
  'DATABASE LINK':{label:'Databázové odkazy',icon:'Plug'},
  DIRECTORY:{label:'Adresáře',icon:'FolderOpen'},
  'JAVA SOURCE':{label:'Java zdrojové kódy',icon:'FileCode2'},
  'JAVA CLASS':{label:'Java třídy',icon:'FileCode2'},
  'JAVA RESOURCE':{label:'Java prostředky',icon:'FileCode2'},
  LIBRARY:{label:'Knihovny',icon:'BookOpen'},
  JOB:{label:'Úlohy',icon:'Clock3'},
  PROGRAM:{label:'Programy',icon:'Code2'},
  SCHEDULE:{label:'Plány',icon:'Clock3'},
};
const defaultOracleTypes = ['TABLE','VIEW','MATERIALIZED VIEW','TRIGGER','INDEX','SEQUENCE','SYNONYM','PACKAGE','PACKAGE BODY','PROCEDURE','FUNCTION','TYPE','TYPE BODY'];

export function buildObjectTree(objects, { databaseType = '', search = '' } = {}) {
  const term = search.trim().toLocaleLowerCase('cs');
  const matches = text => !term || text.toLocaleLowerCase('cs').includes(term);
  const schemas = new Map();
  const group = (schema, type) => {
    if (!schemas.has(schema)) schemas.set(schema, new Map());
    if (!schemas.get(schema).has(type)) schemas.get(schema).set(type, []);
    return schemas.get(schema).get(type);
  };
  if (databaseType === 'oracle') {
    for (const schema of new Set(objects.map(object => object.schema))) {
      for (const type of defaultOracleTypes) {
        if (matches(`${schema} ${type} ${objectKinds[type].label}`)) group(schema, type);
      }
    }
  }
  for (const object of objects) {
    if (matches(`${object.schema}.${object.name} ${object.type} ${objectKinds[object.type]?.label || ''}`)) {
      group(object.schema, object.type).push(object);
    }
  }
  const order = Object.keys(objectKinds);
  const rank = type => order.includes(type) ? order.indexOf(type) : order.length;
  return [...schemas].map(([name, groups]) => ({ name, groups:[...groups]
    .sort(([a],[b]) => rank(a)-rank(b) || a.localeCompare(b))
    .map(([type,items]) => ({ type, items:items.sort((a,b) => a.name.localeCompare(b.name)) })) }));
}
