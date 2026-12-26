import { aliases } from '@affine/reader/spreadsheet';
export { type FormulaName, formulaNames } from '@affine/reader/spreadsheet';
import { I18n } from '@affine/i18n';
export const formulaLibrary = {
  SOMME: {
    alias: aliases['SOMME'],
    get label() {
      return I18n['com.affine.spreadsheet.formula.sum']();
    },
  },
  MOYENNE: {
    alias: aliases['MOYENNE'],
    get label() {
      return I18n['com.affine.spreadsheet.formula.average']();
    },
  },
  MIN: {
    alias: aliases['MIN'],
    get label() {
      return I18n['com.affine.spreadsheet.formula.min']();
    },
  },
  MAX: {
    alias: aliases['MAX'],
    get label() {
      return I18n['com.affine.spreadsheet.formula.max']();
    },
  },
  NB: {
    alias: aliases['NB'],
    get label() {
      return I18n['com.affine.spreadsheet.formula.count']();
    },
  },
  NBVAL: {
    alias: aliases['NBVAL'],
    get label() {
      return I18n['com.affine.spreadsheet.formula.counta']();
    },
  },
  'NB.SI': {
    alias: aliases['NB.SI'],
    get label() {
      return I18n['com.affine.spreadsheet.formula.countif']();
    },
  },
  'SOMME.SI': {
    alias: aliases['SOMME.SI'],
    get label() {
      return I18n['com.affine.spreadsheet.formula.sumif']();
    },
  },
  SI: {
    alias: aliases['SI'],
    get label() {
      return I18n['com.affine.spreadsheet.formula.if']();
    },
  },
  SIERREUR: {
    alias: aliases['SIERREUR'],
    get label() {
      return I18n['com.affine.spreadsheet.formula.iferror']();
    },
  },
  ET: {
    alias: aliases['ET'],
    get label() {
      return I18n['com.affine.spreadsheet.formula.and']();
    },
  },
  OU: {
    alias: aliases['OU'],
    get label() {
      return I18n['com.affine.spreadsheet.formula.or']();
    },
  },
  ARRONDI: {
    alias: aliases['ARRONDI'],
    get label() {
      return I18n['com.affine.spreadsheet.formula.round']();
    },
  },
  ABS: {
    alias: aliases['ABS'],
    get label() {
      return I18n['com.affine.spreadsheet.formula.abs']();
    },
  },
  CONCAT: {
    alias: aliases['CONCAT'],
    get label() {
      return I18n['com.affine.spreadsheet.formula.concat']();
    },
  },
} as const;
