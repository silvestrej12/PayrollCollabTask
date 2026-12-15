import {
  IsDateString,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MinLength,
} from 'class-validator';
import { Role } from '../../common/enums/role.enum';

export class CreateStaffAccountDto {
  @IsEmail()
  email: string;

  @IsString()
  @MinLength(8)
  password: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4,6}$/, {
    message: 'Clock-in PIN must be 4 to 6 numeric digits.',
  })
  clockPin?: string;

  @IsEnum(Role)
  role: Role;

  @IsUUID()
  homeBranchId: string;

  @IsString()
  @IsNotEmpty()
  employeeCode: string;

  @IsString()
  @IsNotEmpty()
  firstName: string;

  @IsOptional()
  @IsString()
  middleName?: string;

  @IsString()
  @IsNotEmpty()
  lastName: string;

  @IsDateString()
  hireDate: string;

  @IsString()
  @IsNotEmpty()
  employmentClassification: string;
}
