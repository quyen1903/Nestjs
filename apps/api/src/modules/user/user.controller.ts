import { Body, Controller, Post, Get, Query, UseGuards, Res } from "@nestjs/common";
import { UserService } from "./user.service";
import { RegisterUserDTO } from "./dto/register.dto";
import { setRefreshCookie } from "../auth/auth-token.util";
import type { Response } from "express";
@Controller('user')
export class ShopController{
    constructor( private readonly userService: UserService ){}

    @Post('registerManual')
    async registerUser(
        @Body() body: RegisterUserDTO,
        @Res({ passthrough: true }) res: Response
    ){
        const result = await this.userService.registerManual(body);
        if (result.refreshToken) setRefreshCookie(res, result.refreshToken);
        return result;
    }
    
}