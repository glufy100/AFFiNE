import { ComponentInstanceSchema } from '@affine/core/blocksuite/group-instance/model';
import {
  ActionButtonBlockSchema,
  LinkedDataBlockSchema,
} from '@affine/core/blocksuite/linked-data/model';
import { describe, expect, it } from 'vitest';

import { getAFFiNEWorkspaceSchema } from './global-schema';

describe('workspace snapshot schema', () => {
  it('registers linked data, action buttons and native component instances in the shared transformer schema', () => {
    const schema = getAFFiNEWorkspaceSchema();
    expect(schema.get('affine:linked-data')).toBe(LinkedDataBlockSchema);
    expect(schema.get('affine:action-button')).toBe(ActionButtonBlockSchema);
    expect(schema.get('affine:component-instance')).toBe(
      ComponentInstanceSchema
    );
    expect(
      schema.safeValidate('affine:component-instance', 'affine:surface')
    ).toBe(true);
    expect(schema.safeValidate('affine:linked-data', 'affine:note')).toBe(true);
    expect(schema.safeValidate('affine:action-button', 'affine:column')).toBe(
      true
    );
  });
});
