import { PrismaClient, RoleCode } from '@prisma/client';
import { hashSecret } from '../src/auth/crypto.util';

const prisma = new PrismaClient();

const DEFAULT_ROLES: Array<{ code: RoleCode; name: string; description: string }> = [
  {
    code: RoleCode.OWNER,
    name: 'Owner',
    description: 'Full business oversight; approved payrolls remain locked.',
  },
  {
    code: RoleCode.ACCOUNTANT,
    name: 'Accountant',
    description: 'Approves payroll & books; blocked from editing attendance.',
  },
  {
    code: RoleCode.PAYROLL_OFFICER,
    name: 'Payroll Officer',
    description: 'Computes payroll runs; cannot approve own prepared runs.',
  },
  {
    code: RoleCode.BRANCH_MANAGER,
    name: 'Branch Manager',
    description: 'Manages staff attendance, OT, and leave within home branch.',
  },
  {
    code: RoleCode.EMPLOYEE,
    name: 'Employee',
    description: 'Personal shift attendance, leave requests, and payslips.',
  },
];

async function main() {
  console.log('Seeding Paylo roles, branch, settings, and initial Owner account...');

  for (const role of DEFAULT_ROLES) {
    await prisma.role.upsert({
      where: { code: role.code },
      update: { name: role.name, description: role.description },
      create: role,
    });
  }

  const mainBranch = await prisma.branch.upsert({
    where: { code: 'MAIN' },
    update: {},
    create: {
      code: 'MAIN',
      name: 'Main Branch',
      region: 'Region VII - Central Visayas',
      geographicalClass: 'Class A',
      address: 'Consolacion, Cebu',
    },
  });

  const existingSettings = await prisma.clientSetting.findFirst();
  if (!existingSettings) {
    await prisma.clientSetting.create({
      data: {
        companyName: 'Paylo Demo Small Business',
        timezone: 'Asia/Manila',
      },
    });
  }

  const ownerRole = await prisma.role.findUniqueOrThrow({
    where: { code: RoleCode.OWNER },
  });

  const passwordHash = await hashSecret('PayloOwner123!');
  const clockPinHash = await hashSecret('123456');

  const ownerUser = await prisma.user.upsert({
    where: { email: 'owner@paylo.ph' },
    update: {},
    create: {
      email: 'owner@paylo.ph',
      passwordHash,
      clockPinHash,
      totpSecret: 'JBSWY3DPEHPK3PXP',
      totpEnabled: true,
      roleId: ownerRole.id,
      homeBranchId: mainBranch.id,
    },
  });

  await prisma.employee.upsert({
    where: { employeeCode: 'EMP-001' },
    update: {},
    create: {
      employeeCode: 'EMP-001',
      userId: ownerUser.id,
      homeBranchId: mainBranch.id,
      firstName: 'Maria Clara',
      lastName: 'Santos',
      hireDate: new Date('2026-01-01'),
      employmentClassification: 'REGULAR',
    },
  });

  // Dedicated staff test account for verifying live QR scan + OTP sign-in
  const employeeRole = await prisma.role.findUniqueOrThrow({
    where: { code: RoleCode.EMPLOYEE },
  });

  const testPasswordHash = await hashSecret('TestPaylo123!');
  const testClockPinHash = await hashSecret('654321');

  const testUser = await prisma.user.upsert({
    where: { email: 'test@paylo.ph' },
    update: {},
    create: {
      email: 'test@paylo.ph',
      passwordHash: testPasswordHash,
      clockPinHash: testClockPinHash,
      totpSecret: 'KVKFKRCPNZQUYMLXOVYDSQKJKZDTSRLD',
      totpEnabled: true,
      roleId: employeeRole.id,
      homeBranchId: mainBranch.id,
    },
  });

  await prisma.employee.upsert({
    where: { employeeCode: 'EMP-TEST' },
    update: {},
    create: {
      employeeCode: 'EMP-TEST',
      userId: testUser.id,
      homeBranchId: mainBranch.id,
      firstName: 'Juan',
      lastName: 'Dela Cruz',
      hireDate: new Date('2026-01-15'),
      employmentClassification: 'REGULAR',
    },
  });

  // Dedicated Web Admin Console account (ADM-001 / PIN 102030)
  const adminPasswordHash = await hashSecret('PayloAdmin123!');
  const adminClockPinHash = await hashSecret('102030');

  const adminUser = await prisma.user.upsert({
    where: { email: 'admin@paylo.ph' },
    update: {
      clockPinHash: adminClockPinHash,
      roleId: ownerRole.id,
      isActive: true,
    },
    create: {
      email: 'admin@paylo.ph',
      passwordHash: adminPasswordHash,
      clockPinHash: adminClockPinHash,
      totpSecret: 'MFRGGZDFMZTWQ2LKNNWG23TPOBYXE43U',
      totpEnabled: true,
      roleId: ownerRole.id,
      homeBranchId: mainBranch.id,
    },
  });

  await prisma.employee.upsert({
    where: { employeeCode: 'ADM-001' },
    update: {
      userId: adminUser.id,
      homeBranchId: mainBranch.id,
    },
    create: {
      employeeCode: 'ADM-001',
      userId: adminUser.id,
      homeBranchId: mainBranch.id,
      firstName: 'System',
      lastName: 'Administrator',
      hireDate: new Date('2026-01-01'),
      employmentClassification: 'REGULAR',
    },
  });

  console.log(
    'Seed complete: EMP-001 (owner@paylo.ph), EMP-TEST (test@paylo.ph), & ADM-001 (admin@paylo.ph, PIN 102030) ready in Supabase.',
  );
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
