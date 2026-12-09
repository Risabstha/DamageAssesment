import { Module } from '@nestjs/common';
import { UserController } from './user.controller.js';
import { UserService } from './user.service.js';
import { UserRepository } from './user.repository.js';
import { AuthModule } from '../auth/auth.module.js';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserEntity } from '../database/entities/user.entity.js';

@Module({
  imports: [AuthModule, TypeOrmModule.forFeature([UserEntity])],
  
  controllers: [UserController],
  providers: [UserService,UserRepository]
})
export class UserModule {}
