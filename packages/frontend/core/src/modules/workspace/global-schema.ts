import { AIChatBlockSchema } from '@affine/core/blocksuite/ai/blocks/ai-chat-block/model';
import { TranscriptionBlockSchema } from '@affine/core/blocksuite/ai/blocks/transcription-block/model';
import { ChartBlockSchema } from '@affine/core/blocksuite/chart/model';
import { ComponentInstanceSchema } from '@affine/core/blocksuite/group-instance/model';
import {
  ActionButtonBlockSchema,
  LinkedDataBlockSchema,
} from '@affine/core/blocksuite/linked-data/model';
import { AffineSchemas } from '@blocksuite/affine/schemas';
import { Schema } from '@blocksuite/affine/store';

let _schema: Schema | null = null;
export function getAFFiNEWorkspaceSchema() {
  if (!_schema) {
    _schema = new Schema();

    _schema.register([
      ...AffineSchemas,
      AIChatBlockSchema,
      ChartBlockSchema,
      ComponentInstanceSchema,
      LinkedDataBlockSchema,
      ActionButtonBlockSchema,
      TranscriptionBlockSchema,
    ]);
  }

  return _schema;
}
