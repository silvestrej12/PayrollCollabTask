import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AccountingModule } from './accounting/accounting.module';
import { AttendanceModule } from './attendance/attendance.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { BranchesModule } from './branches/branches.module';
import { EmployeesModule } from './employees/employees.module';
import { LeaveModule } from './leave/leave.module';
import { OvertimeModule } from './overtime/overtime.module';
import { PayrollModule } from './payroll/payroll.module';
import { PayslipsModule } from './payslips/payslips.module';
import { PrismaModule } from './prisma/prisma.module';
import { RatesModule } from './rates/rates.module';
import { ReportsModule } from './reports/reports.module';
import { SettingsModule } from './settings/settings.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    AuditModule,
    // Track A: Auth, Branches, Staff & Time
    AuthModule,
    UsersModule,
    BranchesModule,
    EmployeesModule,
    AttendanceModule,
    OvertimeModule,
    LeaveModule,
    // Track B: Settings, Rates, Payroll, Accounting & Reports
    SettingsModule,
    RatesModule,
    PayrollModule,
    PayslipsModule,
    AccountingModule,
    ReportsModule,
  ],
})
export class AppModule {}
