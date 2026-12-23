import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

/** Multiple listing videos and virtual tours per property (#568). */
export class AddPropertyVideos1787400000000 implements MigrationInterface {
  name = 'AddPropertyVideos1787400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const hasColumn = await queryRunner.hasColumn('properties', 'videos');
    if (!hasColumn) {
      await queryRunner.addColumn(
        'properties',
        new TableColumn({
          name: 'videos',
          type:
            queryRunner.connection.options.type === 'postgres'
              ? 'jsonb'
              : 'text',
          isNullable: true,
        }),
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const hasColumn = await queryRunner.hasColumn('properties', 'videos');
    if (hasColumn) {
      await queryRunner.dropColumn('properties', 'videos');
    }
  }
}
