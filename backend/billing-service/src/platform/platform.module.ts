import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { WorkspacePlanModule } from '../workspace-plan/workspace-plan.module';
import { PlatformController } from './platform.controller';
import { PlatformJournal } from './platform-journal.service';
import { PlatformWorkspacesService } from './platform-workspaces.service';
import { SupportSessionsService } from './support-sessions.service';

@Module({
  imports: [AuthModule, WorkspacePlanModule],
  controllers: [PlatformController],
  providers: [
    PlatformJournal,
    PlatformWorkspacesService,
    SupportSessionsService,
  ],
})
export class PlatformModule {}
