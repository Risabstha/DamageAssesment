import { Controller, Get, Post, Param, Query, Put, Delete} from '@nestjs/common';

@Controller('api/user')
export class UserController {

    @Get("me")
    me() {
        // Implement logic to get all users
    }
}
