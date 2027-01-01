export async function structure(records, object) {
  const columns = (
    await records('SELECT * FROM pragma_table_xinfo(?)', [object.name])
  ).map((c) => ({
    position: c.cid + 1,
    name: c.name,
    type: c.type,
    nullable: !c.notnull && !c.pk,
    primaryKey: !!c.pk,
    defaultValue: c.dflt_value,
    comment: null,
  }));
  return { columns, comment: null };
}
