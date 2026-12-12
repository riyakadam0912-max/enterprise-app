import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SubmitTaskWorkDto } from './submit-task-work.dto';

describe('SubmitTaskWorkDto', () => {
  it('accepts a submission without a link', async () => {
    const dto = plainToInstance(SubmitTaskWorkDto, {
      submissionLink: '',
      note: 'Completed the assigned work',
    });

    await expect(validate(dto)).resolves.toHaveLength(0);
    expect(dto.submissionLink).toBeUndefined();
  });

  it('still rejects a non-empty invalid link', async () => {
    const dto = plainToInstance(SubmitTaskWorkDto, {
      submissionLink: 'not-a-url',
      note: 'Completed the assigned work',
    });

    await expect(validate(dto)).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ property: 'submissionLink' }),
      ]),
    );
  });
});
