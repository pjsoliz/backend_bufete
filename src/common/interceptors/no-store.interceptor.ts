import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from "@nestjs/common";
import { Response } from "express";
import { Observable } from "rxjs";

/** Respuestas con datos del caso, textos de documentos o resultados de IA: ni el navegador ni un proxy las guardan. */
@Injectable()
export class NoStoreInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    context.switchToHttp().getResponse<Response>().setHeader("Cache-Control", "no-store");
    return next.handle();
  }
}
