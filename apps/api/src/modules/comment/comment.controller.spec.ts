import { CommentController } from './comment.controller';

describe('CommentController', () => {
  it('takes the author from the access token, not from the request body', () => {
    const service = { createComment: jest.fn(), deleteComments: jest.fn() };
    const controller = new CommentController(service as any);
    const account = { accountId: 'token-user' } as any;
    const payload = { commentUserId: 'attacker' } as any;

    controller.createComment(payload, account);
    controller.deleteComment(payload, account);

    expect(service.createComment).toHaveBeenCalledWith('token-user', payload);
    expect(service.deleteComments).toHaveBeenCalledWith('token-user', payload);
  });
});
