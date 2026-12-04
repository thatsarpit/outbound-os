import { leadListWhere } from './leadListFilters.js';

export const maximumLeadSelection = 20_000;
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const validId = id => Number.isSafeInteger(id) && id > 0;

function ids(value) {
  if (!Array.isArray(value) || value.length > maximumLeadSelection || !value.every(validId)) {
    throw fail(400, 'Choose up to 20,000 valid lead IDs.');
  }
  return new Set(value);
}

export function inputSelection(selection) {
  if (!selection || typeof selection !== 'object' || Object.hasOwn(selection, 'filters') === Object.hasOwn(selection, 'leadIds')) {
    throw fail(400, 'Choose selected leads or all filtered results.');
  }
  if (Object.hasOwn(selection, 'leadIds')) {
    const selected = ids(selection.leadIds);
    if (!selected.size) throw fail(400, 'Select at least one lead.');
    return { filters: {}, selected, excluded: new Set() };
  }
  const { filters } = selection;
  if (!filters || typeof filters !== 'object' || Array.isArray(filters) ||
      Object.values(filters).some(value => value != null && !['boolean', 'string', 'number'].includes(typeof value))) {
    throw fail(400, 'Choose valid lead filters.');
  }
  return { filters, selected: null, excluded: ids(selection.excludedLeadIds ?? []) };
}

export async function leadSelectionWhere(db, req, selection) {
  const where = await leadListWhere(db, req, selection.filters);
  if (selection.selected) where.AND.push({ id: { in: [...selection.selected] } });
  if (selection.excluded.size) where.AND.push({ id: { notIn: [...selection.excluded] } });
  return where;
}
