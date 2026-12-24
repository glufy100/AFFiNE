import { I18n, type I18nFuncs } from '@affine/i18n';

type Label = keyof I18nFuncs extends infer K
  ? K extends `com.affine.linked-data.${infer Name}`
    ? Name
    : never
  : never;

export function label(name: Label) {
  return I18n[`com.affine.linked-data.${name}`]();
}
