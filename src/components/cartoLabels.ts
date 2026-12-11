import type { ExpressionSpecification, StyleSpecification } from 'maplibre-gl';
import type { Locale } from '../core/i18n';

const names: Record<Locale, ExpressionSpecification> = {
  zh: [
    'coalesce',
    ['get', 'name:zh-Hans'],
    ['get', 'name:zh'],
    ['get', 'name_zh'],
    ['get', 'name'],
    ['get', 'name:en'],
    ['get', 'name_en'],
  ],
  en: ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name']],
};

function usesPlaceName(field: unknown): boolean {
  if (typeof field === 'string') return /^\{name(?:[:_][\w-]+)?\}$/.test(field);
  if (!Array.isArray(field)) return false;
  return (
    (field[0] === 'get' &&
      typeof field[1] === 'string' &&
      /^name(?:[:_][\w-]+)?$/.test(field[1])) ||
    field.some(usesPlaceName)
  );
}

export function localizeCartoLabels(
  style: StyleSpecification,
  locale: Locale
): StyleSpecification {
  return {
    ...style,
    layers: style.layers.map((layer) =>
      layer.type === 'symbol' && usesPlaceName(layer.layout?.['text-field'])
        ? { ...layer, layout: { ...layer.layout, 'text-field': names[locale] } }
        : layer
    ),
  };
}
